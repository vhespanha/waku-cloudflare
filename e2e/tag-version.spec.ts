import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';

// Every tag goes to a local repo. Only the first test reads the real npm registry.
const script = path.join(import.meta.dirname, 'tag-version.ts');

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim();

let origin: string;

test.beforeEach(() => {
  origin = test.info().outputPath('origin.git');
  git('.', 'init', '--quiet', '--bare', '--initial-branch=main', origin);
});

const tags = () => git(origin, 'for-each-ref', '--format=%(refname) %(objectname)', 'refs/tags');

/** Runs the script in a clone of `origin`. */
async function tagVersion(target: string, registry: string) {
  const clone = test.info().outputPath('clone');
  await fs.rm(clone, { recursive: true, force: true });
  git('.', 'clone', '--quiet', origin, clone);
  const child = spawn(process.execPath, [script, target], {
    cwd: clone,
    env: { ...process.env, npm_config_registry: registry },
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const [exitCode] = await once(child, 'close');
  return { exitCode: exitCode as number | null, output };
}

test('tags the commit that a published package was built from', async () => {
  // From https://www.npmjs.com/package/sigstore/v/3.0.0#provenance
  const commit = '3a57a741bfb9f7c3bca69b63e170fc28e9432e69';
  const source = 'https://github.com/sigstore/sigstore-js';
  git(origin, 'fetch', '--quiet', '--no-tags', '--depth=1', source, `${commit}:refs/heads/main`);

  const { exitCode, output } = await tagVersion('sigstore@3.0.0', 'https://registry.npmjs.org');
  expect(exitCode, output).toBe(0);
  expect(tags()).toBe(`refs/tags/v3.0.0 ${commit}`);
});

/** Adds a commit to `origin` and returns it. */
function addCommit() {
  const tree = git(origin, 'hash-object', '-t', 'tree', '-w', '/dev/null');
  const author = ['-c', 'user.name=test', '-c', 'user.email=test@example.com'];
  const parent = git(origin, 'for-each-ref', '--format=%(objectname)', 'refs/heads/main');
  const parents = parent ? ['-p', parent] : [];
  const added = git(origin, ...author, 'commit-tree', tree, ...parents, '-m', 'test');
  git(origin, 'update-ref', 'refs/heads/main', added);
  return added;
}

/** Runs the script for the newest version, against a registry with these answers. */
async function tagNewest(answers: Record<string, unknown>) {
  const server = createServer((req, res) => {
    const answer = answers[req.url!];
    res.writeHead(answer === undefined ? 404 : typeof answer === 'number' ? answer : 200);
    res.end(JSON.stringify(answer ?? { error: 'Not found' }));
  }).listen(0);
  await once(server, 'listening');
  try {
    const { port } = server.address() as AddressInfo;
    return await tagVersion('waku-cloudflare', `http://localhost:${port}/`);
  } finally {
    server.close();
  }
}

const newest = { '/waku-cloudflare/latest': { version: '0.1.0' } };
const attestationsUrl = '/-/npm/v1/attestations/waku-cloudflare@0.1.0';
const publishAttestation = {
  predicateType: 'https://github.com/npm/attestation/tree/main/specs/publish/v0.1',
};

/** The answer of npm for a version that was built from `gitCommit`. */
function attestations(gitCommit: string) {
  const statement = {
    predicate: { buildDefinition: { resolvedDependencies: [{ digest: { gitCommit } }] } },
  };
  const payload = Buffer.from(JSON.stringify(statement)).toString('base64');
  return {
    attestations: [
      publishAttestation,
      {
        predicateType: 'https://slsa.dev/provenance/v1',
        bundle: { dsseEnvelope: { payload } },
      },
    ],
  };
}

test('tags the newest version, also when `main` has moved on', async () => {
  const released = addCommit();
  addCommit();
  const { exitCode, output } = await tagNewest({
    ...newest,
    [attestationsUrl]: attestations(released),
  });
  expect(exitCode, output).toBe(0);
  expect(tags()).toBe(`refs/tags/v0.1.0 ${released}`);
});

test("does nothing when the package isn't on npm", async () => {
  addCommit();
  const { exitCode, output } = await tagNewest({});
  expect(exitCode, output).toBe(0);
  expect(output).toContain('not on npm');
  expect(tags()).toBe('');
});

for (const [reason, answer] of [
  ['no attestations', undefined],
  ['only the attestation of the publish', { attestations: [publishAttestation] }],
] as const) {
  test(`does nothing when the newest version has ${reason}`, async () => {
    addCommit();
    const { exitCode, output } = await tagNewest({ ...newest, [attestationsUrl]: answer });
    expect(exitCode, output).toBe(0);
    expect(output).toContain('no provenance');
    expect(tags()).toBe('');
  });
}

test('does nothing when the newest version has a tag', async () => {
  const tagged = addCommit();
  git(origin, 'update-ref', 'refs/tags/v0.1.0', tagged);
  const { exitCode, output } = await tagNewest({
    ...newest,
    [attestationsUrl]: attestations(addCommit()),
  });
  expect(exitCode, output).toBe(0);
  expect(output).toContain('already has a tag');
  expect(tags()).toBe(`refs/tags/v0.1.0 ${tagged}`);
});

test('fails when npm is down', async () => {
  addCommit();
  for (const answers of [
    { '/waku-cloudflare/latest': 503 },
    { ...newest, [attestationsUrl]: 503 },
  ]) {
    const { exitCode, output } = await tagNewest(answers);
    expect(exitCode, output).toBe(1);
    expect(output).toContain('answered 503');
    expect(tags()).toBe('');
  }
});

test("fails when the commit isn't in the repo", async () => {
  addCommit();
  const { exitCode, output } = await tagNewest({
    ...newest,
    [attestationsUrl]: attestations('3a57a741bfb9f7c3bca69b63e170fc28e9432e69'),
  });
  expect(exitCode, output).toBe(1);
  expect(tags()).toBe('');
});
