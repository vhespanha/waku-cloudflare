# waku-cloudflare

[Waku](https://waku.gg) apps on Cloudflare Workers can use Durable Objects, Workflows, `WorkerEntrypoint` classes and a custom `fetch`, but only with hand-written build config. And with a login check in `fetch`, `waku build` fails with a 401.

This library replaces that config with one Vite plugin, `workerEntry()`:

- **Worker entry:** everything that your `main` module exports works, in `waku dev` and in the built Worker.
- **Build pass-through:** `waku build` generates your static pages without going through your `fetch`, so a login check doesn't break it.

It is temporary: each part goes away once Waku or Cloudflare makes it unnecessary, and [removing it](#moving-in-and-out) means deleting an import and one line. It is also unofficial: a community project, not affiliated with Waku or Cloudflare.

## Install

Start from a Waku app that already runs on Cloudflare with `@cloudflare/vite-plugin`. [Waku's Cloudflare guide](https://github.com/wakujs/waku/blob/main/docs/guides/cloudflare.mdx) covers that setup. Then run:

```sh
npm install --save-dev waku-cloudflare
```

| Package | Supported versions |
| --- | --- |
| `waku` | `^1.0.0-rc.6` |
| `@cloudflare/vite-plugin` | `>=1.65.0 <1.69.0 \|\| ^1.69.1` |
| `vite` | `^8.3.7` |
| Node | `^22.15.0 \|\| ^24.0.0 \|\| ^26.0.0` |

Version 2 of the Cloudflare plugin isn't supported, and it is what `latest` installs. For version 1, install `@cloudflare/vite-plugin@1`.

## Usage

Add `workerEntry()` next to `cloudflare()`, in either order. Keep the rest of your config:

```ts
// waku.config.ts
import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { workerEntry } from 'waku-cloudflare';

export default defineConfig({
  vite: {
    plugins: [
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
      }),
      workerEntry(),
    ],
  },
});
```

Write a Worker entry that exports your classes and a `fetch` that calls Waku. This example has one Durable Object:

```ts
// src/worker.ts
import waku from './waku.server';

export { Counter } from './counter';

export default {
  async fetch(req, env, ctx) {
    if (new URL(req.url).pathname === '/health') return new Response('ok');
    return waku.fetch(req, env, ctx);
  },
} satisfies ExportedHandler<Env>;
```

```ts
// src/counter.ts
import { DurableObject } from 'cloudflare:workers';

export class Counter extends DurableObject {
  async increment() {
    const count = ((await this.ctx.storage.get<number>('count')) ?? 0) + 1;
    await this.ctx.storage.put('count', count);
    return count;
  }
}
```

`Env` is the type that `npx wrangler types` generates. The default export can also be a `WorkerEntrypoint` class. If you don't need a custom `fetch`, write `export { default } from './waku.server';` instead.

Name that file in `main`, and declare the classes as in any other Worker:

```jsonc
// wrangler.jsonc
{
  // ...your other settings
  "main": "./src/worker.ts",
  "durable_objects": {
    "bindings": [{ "name": "COUNTER", "class_name": "Counter" }]
  },
  "migrations": [{ "tag": "v1", "new_sqlite_classes": ["Counter"] }]
}
```

`waku dev`, `waku build`, `wrangler dev` and `wrangler deploy` then work as usual.

## Login checks

**A login check in `fetch` doesn't protect static pages by default.** Cloudflare serves them, and their data files under `/RSC/`, before your Worker runs. `waku dev` hides this, because there the check does apply to every page.

To protect them, make your Worker run first for everything except the built JavaScript and CSS:

```jsonc
// wrangler.jsonc
"assets": {
  "binding": "ASSETS",
  "directory": "./dist/public",
  "html_handling": "drop-trailing-slash",
  "run_worker_first": ["/*", "!/assets/*"]
}
```

Your `fetch` then has to serve the static files itself, after the check. Replace `loggedIn` with your own check:

```ts
// src/worker.ts
export default {
  async fetch(req, env, ctx) {
    if (!loggedIn(req)) return new Response('login', { status: 401 });
    if (req.method === 'GET' || req.method === 'HEAD') {
      const asset = await env.ASSETS.fetch(req);
      if (asset.status !== 404) return asset;
    }
    return waku.fetch(req, env, ctx);
  },
} satisfies ExportedHandler<Env>;
```

What this costs:

- Every page view counts as a [billed Worker request](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/), also for static pages.
- Everything under `/assets/` stays public: the built JavaScript and CSS, and any file you put in `public/assets/`. Don't put secrets in client components.

`"run_worker_first": true` protects those files too, but a login page then can't load its own scripts unless `fetch` lets them through.

In `waku dev`, scripts aren't under `/assets/`, so a login page can't load them before login, even with the setup above.

**Don't list only your private pages** in `run_worker_first`. Each static page also has a data file under `/RSC/`, and forgetting that path leaks the page's data.

## Testing

`createTestHarness` from `wrangler` runs the built Worker with its bindings. This example tests the app from [Usage](#usage):

```js
// test/worker.test.mjs
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createTestHarness } from 'wrangler';

const server = createTestHarness({
  workers: [{ configPath: './dist/server/wrangler.json' }],
});

before(() => server.listen());
after(() => server.close());

test('the custom fetch answers its own route', async () => {
  const res = await server.fetch('/health');
  assert.equal(await res.text(), 'ok');
});

test('Waku renders the home page', async () => {
  const res = await server.fetch('/');
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<html/);
});

test('the Durable Object counts up', async () => {
  const { COUNTER } = await server.getWorker().getEnv();
  const counter = COUNTER.getByName('test');
  assert.equal(await counter.increment(), 1);
  assert.equal(await counter.increment(), 2);
});
```

It tests the last build, so build first:

```sh
npx waku build && node --test
```

## Static pages and local data

`waku build` renders static pages on your machine, with your local bindings. A static page that reads KV, D1 or another binding gets your local data, and that data is what you deploy.

If a page needs production data, make it dynamic:

```ts
export const getConfig = async () => ({ render: 'dynamic' }) as const;
```

To keep it static, connect the binding to the deployed resource with `remote: true`. See [Cloudflare's docs on remote bindings](https://developers.cloudflare.com/workers/local-development/#remote-bindings).

## Moving in and out

### From Waku's recipe

If you followed "Durable Objects" in Waku's guide, remove the `worker` input and the `worker-main` plugin from `waku.config.ts`, then add `workerEntry()`. `worker.ts` and `wrangler.jsonc` don't change.

```diff
 // waku.config.ts
+import { workerEntry } from 'waku-cloudflare';

 export default defineConfig({
   vite: {
     environments: {
       rsc: {
         build: {
           rolldownOptions: {
             platform: 'neutral',
-            input: { worker: './src/worker.ts' },
           },
         },
       },
     },
     plugins: [
       cloudflare({ /* ... */ }),
-      {
-        name: 'worker-main',
-        generateBundle: { /* ... */ },
-      },
+      workerEntry(),
     ],
   },
 });
```

### Back to Waku alone

Remove `workerEntry()` and its import, then follow [Waku's current guide](https://github.com/wakujs/waku/blob/main/docs/guides/cloudflare.mdx#durable-objects). `worker.ts` and `wrangler.jsonc` don't change here either.

**If your `fetch` has a login check,** `waku build` will fail with `Static file build request failed with 401` until Waku fixes that.

## Development

With Nix and direnv, run `direnv allow`. With Nix alone, run `nix develop`. Otherwise you need Node 24 and Corepack.

Run `pnpm install`, then the two commands CI runs: `nix flake check` checks the Nix and workflow files, and `nix develop -c pnpm test` lints and builds the library and tests it on the apps in `e2e/fixtures/`.

The [spec](https://github.com/vhespanha/waku-cloudflare/issues/16) says what the first release does, and the [research notes](docs/research/2026-12-25-initial-findings.md) say what was tested. Changes are in the [changelog](CHANGELOG.md), and [releasing](docs/releasing.md) says how a version gets to npm.

## License

[MIT](LICENSE)
