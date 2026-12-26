// The build and deploy commands of the test Worker, for Cloudflare's Workers Builds.
// Both run in the directory of the test app. Settings: docs/test-worker.md
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

const run = (
  file: string,
  args: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv } = {},
) => execFileSync(file, args, { stdio: 'inherit', ...options });

/** Installs the packed library in the test apps, then builds the app. */
function build() {
  const pnpm = (...args: string[]) => run('pnpm', args, { cwd: root });
  pnpm('install', '--frozen-lockfile');
  pnpm('pack', '--out', 'package.tgz');
  const overrides = JSON.stringify({ 'waku-cloudflare': 'file:package.tgz' });
  pnpm('config', 'set', '--location=project', '--json', 'overrides', overrides);
  // The override changes the lockfile. Everything else stays pinned.
  pnpm('install', '--no-frozen-lockfile');
  if (fs.realpathSync('node_modules/waku-cloudflare') === root) {
    throw new Error('The test app still uses the linked library, not the packed one.');
  }
  run(process.execPath, ['node_modules/waku/cli.js', 'build']);
}

/** Deploys the app, and returns where it runs and which version was deployed. */
function deploy() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-worker-'));
  const outputFile = path.join(dir, 'wrangler.ndjson');
  run(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy'], {
    env: { ...process.env, WRANGLER_OUTPUT_FILE_PATH: outputFile },
  });
  const entries = fs
    .readFileSync(outputFile, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line));
  const deployed = entries.find(({ type }) => type === 'deploy');
  const url = deployed?.targets?.find((target: string) => /^https?:/.test(target));
  if (!url || !deployed.version_id) {
    throw new Error(`wrangler did not report a URL and a version: ${JSON.stringify(deployed)}`);
  }
  return { url: url as string, version: deployed.version_id as string };
}

async function check(url: string, version: string) {
  // A fixed test value. The Worker is public and protects nothing.
  const login = { authorization: 'Bearer ok' };
  const request = async (route: string, headers: Record<string, string> = login) => {
    const signal = AbortSignal.timeout(30_000);
    const res = await fetch(new URL(route, url), { headers, signal });
    return { status: res.status, body: await res.text() };
  };
  const expectBody = async (route: string, expected: string) => {
    const { status, body } = await request(route);
    if (status !== 200 || !body.includes(expected)) {
      throw new Error(`${route} should contain "${expected}", but answered ${status}: ${body}`);
    }
    return body;
  };
  const count = async () => Number(/count=(\d+)/.exec(await expectBody('/', 'count='))?.[1]);

  // Until the new version is live, the checks could pass on the previous one.
  const deadline = Date.now() + 180_000;
  for (;;) {
    const answer = await request('/version').catch((error: unknown) => ({ body: String(error) }));
    if (answer.body === version) break;
    if (Date.now() > deadline) {
      throw new Error(`Version ${version} is not live at ${url}. Last answer: ${answer.body}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }

  const checks: Record<string, () => Promise<unknown>> = {
    async 'Durable Object'() {
      const [first, second] = [await count(), await count()];
      if (!(second > first)) throw new Error(`The count went from ${first} to ${second}.`);
    },
    Workflow: () => expectBody('/workflow', 'workflow=complete: hello from the workflow'),
    WorkerEntrypoint: () => expectBody('/rpc', 'rpc=hello waku'),
    'custom fetch': () => expectBody('/own-route', 'answered by the custom fetch'),
    'static page': () => expectBody('/static', 'var=from-var'),
    async 'login check'() {
      const { status } = await request('/', {});
      if (status !== 401) throw new Error(`/ should answer 401 without a login, not ${status}.`);
    },
  };
  for (const [name, runCheck] of Object.entries(checks)) {
    try {
      await runCheck();
      console.log(`passed: ${name}`);
    } catch (error) {
      console.error(`failed: ${name}. ${error}`);
      process.exitCode = 1;
    }
  }
}

// The build changes tracked files, and nobody should deploy by hand by accident.
if (process.env.WORKERS_CI !== '1' || process.env.WORKERS_CI_BRANCH !== 'main') {
  throw new Error('This command only runs in Workers Builds, on `main`. See docs/test-worker.md.');
}

const command = process.argv[2];
if (command === 'build') {
  build();
} else if (command === 'deploy') {
  const { url, version } = deploy();
  await check(url, version);
} else {
  throw new Error(`Unknown command "${command}". Expected "build" or "deploy".`);
}
