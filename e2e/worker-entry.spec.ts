import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import {
  builtMain,
  createApp,
  hasSince,
  installPluginV2,
  serveBuild,
  startBuiltWorker,
  startWakuDev,
  wakuBuild,
  wakuDevExit,
  wrangler,
  type Server,
} from './app.ts';

// The groups run in parallel. The tests in a group share a server and run in order.
test.describe.configure({ mode: 'parallel' });

// What the login check in the app's `fetch` expects.
const login = { authorization: 'Bearer ok' };

const versionsFound = /Versions found: waku \d\S+, @cloudflare\/vite-plugin \d\S+, vite \d\S+\./;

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

      const get = async (route: string) => {
        const res = await server!.fetch(route, { headers: login });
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

      test('a login check answers before Waku', async () => {
        expect((await server!.fetch('/')).status).toBe(401);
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
  for (const binding of ['ASSETS', 'COUNTER', 'FLOW', 'MY_VAR', 'RPC', 'VERSION']) {
    expect(deploy.output).toContain(`env.${binding} `);
  }
});

for (const [kind, replace] of [
  ['an object', {}],
  ['a class', { 'src/worker.ts': 'variants/class.worker.ts' }],
] as const) {
  test(`a login check doesn't break the build, with ${kind} as the default export`, async () => {
    const dir = await createApp('worker-entry', replace);
    const server = await startBuiltWorker(dir);
    try {
      expect(await builtMain(dir)).toBe('worker.js');
      expect(await (await server.fetch('/static')).text()).toContain('var=from-var');
      expect((await server.fetch('/')).status).toBe(401);
      expect((await server.fetch('/', { headers: login })).status).toBe(200);
      const forged = await server.fetch('/__waku_internal_build_static_files', {
        headers: { 'x-waku-internal-build-token': 'forged' },
      });
      expect(forged.status).toBe(401);
    } finally {
      await server.close();
    }
  });
}

// The setup that the README recommends for login checks.
for (const [mode, startServer] of modes) {
  test(`the README's login setup protects static files, ${mode}`, async () => {
    const dir = await createApp('worker-entry', {
      'src/worker.ts': 'variants/login-setup.worker.ts',
    });
    const config = path.join(dir, 'wrangler.jsonc');
    const assets = '"assets": {';
    await fs.writeFile(
      config,
      (await fs.readFile(config, 'utf8')).replace(
        assets,
        `${assets} "run_worker_first": ["/*", "!/assets/*"],`,
      ),
    );
    const server = await startServer(dir);
    try {
      for (const [file, content] of [
        ['/static', 'var=from-var'],
        ['/RSC/R/static.txt', 'var=from-var'],
        ['/robots.txt', 'User-agent'],
        ['/', 'count=1'],
      ] as const) {
        expect((await server.fetch(file)).status, file).toBe(401);
        const res = await server.fetch(file, { headers: login });
        expect(res.status, file).toBe(200);
        expect(await res.text(), file).toContain(content);
      }
    } finally {
      await server.close();
    }
  });
}

test('main is the Worker entry after static generation fails', async () => {
  const dir = await createApp('worker-entry', {
    'src/pages/static.tsx': 'variants/failing.page.tsx',
  });
  const { exitCode, output } = await wakuBuild(dir);
  // Before @cloudflare/vite-plugin 1.65.0, the preview server ends the response as if nothing
  // failed. Waku then exits with 0 and no static files, also without this library.
  if (await hasSince(dir, '@cloudflare/vite-plugin', 1, 65)) {
    expect(exitCode, output).not.toBe(0);
  }
  expect(output).toContain('this page fails');
  expect(await builtMain(dir)).toBe('worker.js');
});

test('the build entry only answers local requests', async () => {
  const dir = await createApp('worker-entry');
  const build = await wakuBuild(dir);
  expect(build.exitCode, build.output).toBe(0);

  const server = await serveBuild(dir, 'build.js');
  try {
    // No login: the build entry skips the user's `fetch`.
    expect((await server.fetch('/')).status).toBe(200);
    expect((await server.fetch('http://example.com/')).status).toBe(503);
  } finally {
    await server.close();
  }
});

for (const [problem, replace, message] of [
  [
    'wrangler.json is missing',
    { 'waku.config.ts': 'variants/no-wrangler-json.config.ts' },
    'wrangler.json is missing',
  ],
  [
    'the Worker entry is missing',
    { 'waku.config.ts': 'variants/no-worker-chunk.config.ts' },
    'the Worker entry is missing',
  ],
  [
    'the build entry is missing',
    { 'waku.config.ts': 'variants/no-build-chunk.config.ts' },
    'the build entry is missing',
  ],
  [
    'static generation skips the build entry and gets a login page that answers 200',
    {
      'waku.config.ts': 'variants/no-preview-hook.config.ts',
      'src/worker.ts': 'variants/login-page-200.worker.ts',
    },
    'static generation did not use the build entry',
  ],
  [
    'main is left on the build entry',
    { 'waku.config.ts': 'variants/main-not-restored.config.ts' },
    '`main` is not the Worker entry',
  ],
] as const) {
  test(`the build stops when ${problem}`, async () => {
    const { exitCode, output } = await wakuBuild(await createApp('worker-entry', replace));
    expect(exitCode, output).not.toBe(0);
    expect(output).toContain(`[waku-cloudflare] ${message}`);
    expect(output).toMatch(versionsFound);
  });
}

for (const [command, runCommand] of [
  ['waku build', wakuBuild],
  ['waku dev', wakuDevExit],
] as const) {
  test(`${command} stops when v2 of the Cloudflare plugin is installed`, async () => {
    const dir = await createApp('worker-entry');
    await installPluginV2(dir);
    const { exitCode, output } = await runCommand(dir);
    expect(exitCode, output).toBe(1);
    expect(output).toContain('[waku-cloudflare] version 2 of `@cloudflare/vite-plugin`');
    expect(output).toMatch(/Versions found: .*@cloudflare\/vite-plugin 2\./);
    expect(output).not.toContain('cf migrate');
  });

  for (const [problem, variant, message] of [
    ['cloudflare() is missing', 'no-cloudflare', '`cloudflare()` is missing'],
    [
      'cloudflare() does not use the rsc environment',
      'no-rsc-environment',
      '`cloudflare()` does not run the `rsc` environment',
    ],
    ["Waku's index input is missing", 'no-index-input', "Waku's `index` input is missing"],
  ] as const) {
    test(`${command} stops when ${problem}`, async () => {
      const { exitCode, output } = await runCommand(
        await createApp('worker-entry', { 'waku.config.ts': `variants/${variant}.config.ts` }),
      );
      expect(exitCode, output).toBe(1);
      expect(output).toContain(`[waku-cloudflare] ${message}`);
      expect(output).toMatch(versionsFound);
    });
  }
}
