import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer, type IncomingMessage } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createApp, startBuiltWorker, type Server } from './app.ts';
import { run } from './run.ts';

// The deploy command runs against a stand-in for `wrangler`, which reports a local URL as deployed.
// `playwright.config.ts` also keeps the real `wrangler` from reaching Cloudflare.
const script = path.join(import.meta.dirname, 'test-worker.ts');
const noCi = {
  WORKERS_CI: '',
  WORKERS_CI_BRANCH: '',
  WRANGLER_OUTPUT_FILE_PATH: '',
  WRANGLER_OUTPUT_FILE_DIRECTORY: '',
};
const workersBuilds = { WORKERS_CI: '1', WORKERS_CI_BRANCH: 'main' };

type Answer = { status: number; body: string };

let dir: string;
let worker: Server;
let version: string;

test.beforeAll(async () => {
  dir = await createApp('worker-entry');
  worker = await startBuiltWorker(dir);
  const res = await worker.fetch('/version', { headers: { authorization: 'Bearer ok' } });
  version = await res.text();
});
test.afterAll(() => worker?.close());

/** Runs the deploy command. `answer` can replace the answer of the Worker to a request. */
async function deploy(
  answer: (req: IncomingMessage) => Answer | undefined = () => undefined,
  env: Record<string, string> = workersBuilds,
) {
  const server = createServer(async (req, res) => {
    let result = answer(req);
    if (!result) {
      const { authorization } = req.headers;
      const real = await worker.fetch(req.url!, {
        headers: authorization ? { authorization } : {},
      });
      result = { status: real.status, body: await real.text() };
    }
    res.writeHead(result.status).end(result.body);
  }).listen(0);
  await once(server, 'listening');

  const deployed = path.join(dir, 'deployed.txt');
  await fs.rm(deployed, { force: true });
  await replaceWrangler({
    deployed,
    output: {
      type: 'deploy',
      version_id: version,
      targets: [`http://localhost:${(server.address() as AddressInfo).port}`, 'workflow: flow'],
    },
  });
  try {
    const result = await run([script, 'deploy'], { cwd: dir, env: { ...noCi, ...env } });
    const wranglerArgs = await fs.readFile(deployed, 'utf8').catch(() => undefined);
    return { ...result, wranglerArgs };
  } finally {
    server.close();
  }
}

async function replaceWrangler({ deployed, output }: { deployed: string; output: object }) {
  const bin = path.join(dir, 'node_modules/wrangler/bin');
  await fs.rm(path.join(dir, 'node_modules/wrangler'), { recursive: true });
  await fs.mkdir(bin, { recursive: true });
  await fs.writeFile(
    path.join(bin, 'wrangler.js'),
    `const fs = require('node:fs');
    fs.writeFileSync(${JSON.stringify(deployed)}, process.argv.slice(2).join(' '));
    const { WRANGLER_OUTPUT_FILE_PATH: file, WRANGLER_OUTPUT_FILE_DIRECTORY: dir } = process.env;
    const name = 'wrangler-output-' + new Date().toISOString().replace(/[T:.]/g, '-') + '.json';
    fs.appendFileSync(file || dir + '/' + name, ${JSON.stringify(
      `{"type":"wrangler-session"}\n${JSON.stringify(output)}\n`,
    )});`,
  );
}

test('the deploy command passes when every check passes', async () => {
  const { exitCode, output, wranglerArgs } = await deploy();
  expect(exitCode, output).toBe(0);
  expect(wranglerArgs).toBe('deploy');
});

const broken: Answer = { status: 200, body: 'broken' };

for (const [check, answer] of [
  [
    'Durable Object',
    (req) =>
      req.url === '/' && req.headers.authorization ? { status: 200, body: 'count=1' } : undefined,
  ],
  ['Workflow', (req) => (req.url === '/workflow' ? broken : undefined)],
  ['WorkerEntrypoint', (req) => (req.url === '/rpc' ? broken : undefined)],
  ['custom fetch', (req) => (req.url === '/own-route' ? broken : undefined)],
  [
    'static page',
    (req) => (req.url === '/static' ? { status: 500, body: 'var=from-var' } : undefined),
  ],
  ['login check', (req) => (req.headers.authorization ? undefined : broken)],
] satisfies [string, (req: IncomingMessage) => Answer | undefined][]) {
  test(`the deploy command fails when the ${check} is broken`, async () => {
    const { exitCode, output, wranglerArgs } = await deploy(answer);
    expect(exitCode, output).toBe(1);
    expect(output).toContain(`failed: ${check}`);
    expect(output.match(/^failed: /gm)).toHaveLength(1);
    expect(wranglerArgs).toBe('deploy');
  });
}

test('the deploy command waits until the new version answers', async () => {
  let requests = 0;
  const { exitCode, output } = await deploy((req) => {
    if (req.url !== '/version') return requests < 3 ? broken : undefined;
    return ++requests < 3 ? { status: 200, body: 'the previous version' } : undefined;
  });
  expect(exitCode, output).toBe(0);
  expect(requests).toBe(3);
});

test('the deploy command waits for a Workflow that starts slowly', async () => {
  let requests = 0;
  const { exitCode, output } = await deploy((req) =>
    req.url === '/workflow' && ++requests < 3
      ? { status: 200, body: 'workflow=queued: undefined' }
      : undefined,
  );
  expect(exitCode, output).toBe(0);
  expect(requests).toBe(3);
});

// Workers Builds may read the output of `wrangler` too.
test('the deploy command leaves the output of wrangler where the environment asks for it', async () => {
  const outputs = test.info().outputPath('outputs');
  await fs.mkdir(outputs);
  const file = path.join(outputs, 'wrangler-output-2026-01-01.json');
  const earlier = `${JSON.stringify({ type: 'deploy', version_id: 'earlier', targets: ['http://localhost:1'] })}\n`;
  await fs.writeFile(file, earlier);

  const toDirectory = await deploy(undefined, {
    ...workersBuilds,
    WRANGLER_OUTPUT_FILE_DIRECTORY: outputs,
  });
  expect(toDirectory.exitCode, toDirectory.output).toBe(0);
  const added = (await fs.readdir(outputs)).filter((name) => name !== path.basename(file));
  expect(added).toHaveLength(1);
  expect(await fs.readFile(path.join(outputs, added[0]!), 'utf8')).toContain(version);
  expect(await fs.readFile(file, 'utf8')).toBe(earlier);

  const toFile = await deploy(undefined, {
    ...workersBuilds,
    WRANGLER_OUTPUT_FILE_PATH: file,
    WRANGLER_OUTPUT_FILE_DIRECTORY: outputs,
  });
  expect(toFile.exitCode, toFile.output).toBe(0);
  expect(await fs.readFile(file, 'utf8')).toContain(version);
  expect(await fs.readdir(outputs)).toHaveLength(2);
});

for (const [where, env] of [
  ['outside Workers Builds', {}],
  ['on another branch', { ...workersBuilds, WORKERS_CI_BRANCH: 'feature' }],
] as const) {
  test(`the deploy command doesn't deploy ${where}`, async () => {
    const { exitCode, output, wranglerArgs } = await deploy(undefined, env);
    expect(exitCode, output).toBe(1);
    expect(output).toContain('only runs in Workers Builds, on `main`');
    expect(wranglerArgs).toBeUndefined();
  });
}
