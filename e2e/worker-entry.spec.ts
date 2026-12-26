import { expect, test } from '@playwright/test';
import {
  createApp,
  startBuiltWorker,
  startWakuDev,
  wakuBuild,
  wrangler,
  type Server,
} from './app.ts';

// The groups run in parallel. The tests in a group share a server and run in order.
test.describe.configure({ mode: 'parallel' });

const modes = [
  ['built Worker', startBuiltWorker],
  ['waku dev', startWakuDev],
] as const;

const orders = [
  ['after cloudflare()', {}],
  ['before cloudflare()', { 'waku.config.ts': 'variants/worker-entry-first.config.ts' }],
] as const;

for (const [mode, startServer] of modes) {
  for (const [order, replace] of orders) {
    test.describe(`${mode}, workerEntry() ${order}`, () => {
      test.describe.configure({ mode: 'default' });

      let server: Server | undefined;

      const get = async (path: string) => {
        const res = await server!.fetch(path);
        const body = await res.text();
        expect(res.status, body).toBe(200);
        return body;
      };

      test.beforeAll(async () => {
        server = await startServer(await createApp('worker-entry', replace));
      });
      test.afterAll(() => server?.close());

      test('a Durable Object counts up after a reload', async () => {
        expect(await get('/')).toContain('count=1');
        expect(await get('/')).toContain('count=2');
      });

      test('a Workflow runs to completion', async () => {
        expect(await get('/workflow')).toContain('workflow=complete: hello from the workflow');
      });

      test('a WorkerEntrypoint answers a call', async () => {
        expect(await get('/rpc')).toContain('rpc=hello waku');
      });

      test('a custom fetch answers its own route', async () => {
        expect(await get('/own-route')).toBe('answered by the custom fetch');
      });

      test('a static page shows a var', async () => {
        expect(await get('/static')).toContain('var=from-var');
      });
    });
  }
}

test('wrangler deploy finds every binding without --config', async () => {
  const dir = await createApp('worker-entry');
  const build = await wakuBuild(dir);
  expect(build.exitCode, build.output).toBe(0);

  const deploy = await wrangler(dir, 'deploy', '--dry-run');
  expect(deploy.exitCode, deploy.output).toBe(0);
  for (const binding of ['ASSETS', 'COUNTER', 'FLOW', 'MY_VAR', 'RPC']) {
    expect(deploy.output).toContain(`env.${binding} `);
  }
});

for (const [missing, variant, message] of [
  ['wrangler.json', 'no-wrangler-json', 'wrangler.json is missing'],
  ['the Worker entry', 'no-worker-chunk', 'the Worker entry is missing'],
] as const) {
  test(`the build stops when ${missing} is missing`, async () => {
    const dir = await createApp('worker-entry', {
      'waku.config.ts': `variants/${variant}.config.ts`,
    });
    const { exitCode, output } = await wakuBuild(dir);
    expect(exitCode, output).not.toBe(0);
    expect(output).toContain(`[waku-cloudflare] ${message}`);
  });
}
