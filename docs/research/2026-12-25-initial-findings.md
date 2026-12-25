# Initial findings

Researched 2026-12-25, before the [spec for the first release](https://github.com/vhespanha/waku-cloudflare/issues/16). Where they differ, the spec wins.

**Versions:** `waku` 1.0.0-rc.7, `@cloudflare/vite-plugin` 1.72.4 and 2.2.3, `wrangler` 4.177.0, `cf` 1.4.0, `workerd` 2026-12-17, Node 24, Linux. Sources: `wakujs/waku` at `b930628d`, `cloudflare/workers-sdk` at `f6b0459f`, `cloudflare/workerd` at `d414dcc`.

"Tested" means run locally that day. "Source" means read in code or docs, not run. Nothing was deployed. Waku's own Durable Objects recipe ([PR 2559](https://github.com/wakujs/waku/pull/2559)) hasn't been deployed either, only checked with `--dry-run`.

## Main findings

1. **v2 works from outside Waku.** A plugin of about 100 lines gets a full pass, but it depends on internals of both Waku and the Cloudflare plugin.
2. **The Worker entry needs no option and no config reading.** The Cloudflare plugin has a virtual module that already follows `main`. The same line works for v1 and v2.
3. **The guide's `environments` block can go.** It made no difference in Waku's own template either.
4. **Cloudflare now recommends `cf` and v2 for new apps,** which raises the priority of milestone 2.

## Milestone 1: Worker entry (v1)

### What works (tested)

With an extra `worker` input in the `rsc` environment, and `main` in the generated `wrangler.json` pointing to it, in both `waku dev` and `waku build` + `wrangler dev`:

- A Durable Object, a Workflow and a `WorkerEntrypoint` exported from `src/worker.ts` work from pages.
- A custom `fetch` can answer some routes itself and pass the rest to Waku.
- A static page reads a var at build time.
- `wrangler deploy --dry-run` lists every binding without `--config`.

### Constraints from Waku's build (source)

- **Keep Waku's `index` input and `index.js`.** Waku's dev server reads the input, static generation loads the file, and the Cloudflare plugin stops the build when no entry chunk is named `index`. So the Worker entry is added next to `index` and can't replace it.
- **`index.js` must not import the user's classes.** Node loads it for static generation, and Node can't load `cloudflare:workers`.

### Use the virtual entry (tested)

```ts
input: { worker: 'virtual:cloudflare/worker-entry' }
```

- It re-exports the user's `main` (v1) or `entrypoint` (v2), so there is no path to repeat and no need for `unstable_readConfig`. The `wrangler.json` rewrite of `main` is still needed.
- It passed in `waku dev`, `wrangler dev`, v2's preview and plain `workerd`.
- Source: it also injects the Node globals for `nodejs_compat`. Waku replaces the plugin's `index` input with its own, so a build that starts from Waku's `index` appears to miss that. Not tested.
- **Risk:** the ID isn't in the plugin's README or changelog, so treat it as internal. Fallback: `unstable_readConfig` on v1, or an explicit option. `unstable_readConfig` comes from `wrangler` and returns `main` as an absolute path (tested).

### The `environments` block (tested)

The template (Tailwind, React Compiler), plus client components, a server action, a Durable Object and streaming, ran with and without the block:

- Server JavaScript was the same size to the byte (1,010,998).
- Both passed every route, in dev and production. Without the block, a browser check also passed: hydration, a server action that calls a Durable Object, and Tailwind styles, with no console errors.
- Both dev servers re-optimized dependencies once on a cold cache, so the block doesn't prevent that.

The block came in with Waku PRs 1957 and 2087. The second is titled "node_compat warning", so it was probably a workaround for warnings. No such warning appeared in these builds. Not tested: older plugin versions.

### Custom `fetch` with a login check (tested)

- Without a pass-through, the build fails with `Static file build request failed with 401`. Waku generates static files by requesting `/__waku_internal_build_static_files` from the built Worker, so the request goes through the user's `fetch`.
- Letting a request through only when its `x-waku-internal-build-token` header equals `env.WAKU_INTERNAL_BUILD_TOKEN` fixes it. The variable exists only during the build and wasn't left in `dist`, so a deployed Worker never takes that branch.
- Both names are Waku internals. A wrapper in the library would keep them out of user code.

### Current compatibility date (tested)

Everything passed with `2026-12-17` as well as Waku's default `2025-11-17`.

## Milestone 2: v2 (tested)

Passed with `spikes/v2-bridge` and with the template app: `waku dev`, `waku build`, v2's preview, `cf deploy --prebuilt --dry-run`, and a browser check of hydration, server actions and streaming.

| Expected blocker | Finding |
| --- | --- |
| Refuses to start without `cloudflare.config.ts` | Write it by hand. The spike has one with every binding type we use |
| Waku sets `outDir` itself | Not a blocker: v2 overrides it in a later hook |
| `dist/server/__waku_build_metadata.js` can't be written | The bridge creates `dist/server` and copies the file into v2's bundle |
| Static generation runs too early | The bridge calls v2's output hook just before static generation |
| `cf` may refuse to deploy | `cf deploy --prebuilt --dry-run` lists every binding |

**`cf migrate` can't write the config (tested).** It stops with "cf does not support Waku projects yet".

Without the bridge, v2 writes to `.cloudflare/output/v1/workers/default/`, and `waku build` fails when it writes the metadata file to `dist/server` (from [PR 2531](https://github.com/wakujs/waku/pull/2531), not re-tested).

How the bridge works: in `configResolved` it finds three plugins by name and replaces their `buildApp` hooks.

- `waku:vite-plugins:build-metadata`
- `waku:vite-plugins:static-build`
- `vite-plugin-cloudflare:build-output`

Traps, each of which broke a run:

- **v2's output hook can only run once.** Waku's nested preview server reuses the same `cloudflare()` instance and switches it to preview mode.
- **The build token must be removed even when the build fails.** v2 has no `dist/server/wrangler.json`, so the bridge puts the token in `worker.config.json` and restores the file in a `finally`. An early version left it in the output.
- **The metadata file is written twice.** The second version holds the cached static layouts. Copying only the first gives a 500 on dynamic pages under a static layout.
- **Waku writes a `wrangler.jsonc`** when the project has none. v2 ignores it, but it's confusing.

Other notes:

- Waku drops a built-in plugin when the user supplies one with the same name (`combined-plugins.ts`). That is another way in, but it means copying Waku's code.
- Smallest upstream change that would remove most of the bridge: Waku writing to the directories Vite reports, not to `dist`. Discussion 2571 already lists it.
- Not tested: auxiliary Workers, containers, `cf dev`, `cf build`, a real deploy.

## Milestone 3: plain workerd (tested)

- Durable Objects, KV, R2, D1, a queue with its consumer, and a Workflow run to completion all worked.
- Durable Object, KV and D1 data survived a restart.
- **`--experimental` is required** because of the assets binding. `workerd` refuses to start without it.
- **`services` is still refused,** but `import { exports } from 'cloudflare:workers'` lets a Worker call its own `WorkerEntrypoint`. It worked in all runtimes tested, with compatibility date 2026-12-17. The build warning for a dropped self-binding can suggest it.
- Be careful when dropping empty keys: my first filter also dropped `compatibility_flags`, and the Worker failed with `No such module "node:async_hooks"`.
- Accepted but not in the spike's allowlist: `secrets`, `exports`, `secrets_store_secrets`, `ratelimits`, `observability`.
- Not tested in a browser: client components and server actions.
- Not tested at all: streaming, and a build without the Cloudflare plugin.

### The config file `workerd` needs

`workerd` can't read the Cloudflare plugin's `dist/server/wrangler.json`: it stops with ``unknown field `configPath` `` (tested). Without that plugin, Waku's own generated file is refused too, because of `rules`. Waku keeps `rules` because Wrangler needs it ([issue 2560](https://github.com/wakujs/waku/issues/2560)). So `workerd` needs a second file, and the first one can stay as it is.

What worked (tested, see `spikes/workerd-self-host/mkwd.mjs`):

- **Its own directory,** such as `dist/workerd/`, with `main` and `assets.directory` rewritten relative to it.
- **An allowlist of keys,** because one unknown key stops `workerd`. The error prints the accepted keys.
- **`no_bundle: true` and no `rules`.** Waku's chunks load without a second bundling step. On NixOS, letting `workerd` bundle failed, because it ran the native `esbuild` binary through Node.

```sh
workerd serve dist/workerd/wrangler.json --experimental --data-dir=<data> --socket-addr=http=127.0.0.1:8080
```

From [`wrangler.rs`](https://github.com/cloudflare/workerd/blob/d414dcc/src/workerd/server/cli/wrangler.rs) (source):

- When it looks in a directory, `workerd` tries `wrangler.json`, then `wrangler.jsonc`. It doesn't support `wrangler.toml`.
- Keys that only affect deploys, such as `routes` and `observability`, are ignored with a warning. Every other unknown key is an error.

**Dropped bindings fail at runtime, not at startup.** Without `services`, the `WorkerEntrypoint` binding was `undefined` and its page returned 500 (tested). `ai`, `vectorize` and `hyperdrive` aren't accepted either. A build step has to warn about every binding it drops.

### Limits of self-hosting

- `workerd` is only a runtime: TLS, restarts and backups of the data directory are up to the user.
- The accepted keys can change between releases, so tests should pin `workerd`.

## Other seams

- **Auxiliary Workers (tested):** `auxiliaryWorkers` works in `waku dev`, but `waku build` fails with `Could not read file: dist/aux_worker/wrangler.json`, because static generation starts before that Worker is built. The fix is a plugin with `buildApp: { order: 'pre' }` that builds every environment other than `client`, `ssr` and `rsc` (`spikes/auxiliary-workers`). A user asked about calls between Workers in [Discussion 2284](https://github.com/wakujs/waku/discussions/2284). With the fix, both Workers run under one `wrangler dev -c dist/server/wrangler.json -c dist/aux_worker/wrangler.json`. `.wrangler/deploy/config.json` lists both. Deploying the pair is untested.
- **Testing (tested):** `createTestHarness` from `wrangler` runs the built Worker from any Node test runner. Three tests took about a second, so a recipe may be enough and a helper unnecessary. For v2, Cloudflare has `@cloudflare/test-server` (experimental, not tried). `@cloudflare/vitest-pool-workers` is now `@cloudflare/vitest-plugin`. From the user's earlier research, not re-tested: Vitest can't run Waku's dev pipeline in `workerd`, but it can load the built Worker through a small entry that also exports the classes.
- **Bindings at build time (tested):** a static page read a value seeded in local KV, so static pages see local data. Cloudflare's docs say to use `remote: true` on the binding for production data; not tested, because it needs an account.
- **`ctx.props` (source):** the adapter gives Hono a new context with only `waitUntil`, `passThroughOnException` and `props: undefined`, so `ctx.props` never reaches middleware. It may be better fixed in Waku.

## State of v1 and v2

- v2.0.0 came out on 2026-12-08. v1 still gets patches: 1.72.4 is from 2026-12-23, on the `latest-1` tag.
- Cloudflare's docs call `cf` "the recommended default for all new applications" and advise existing Wrangler projects to try migrating.
- I found no end date for v1.
- v2 needs Vite 7 or later. v1 accepts Vite 6.

## Questions for wayfinder

Answered in the [spec](https://github.com/vhespanha/waku-cloudflare/issues/16), except whether to post to Discussion 2571, which is the user's call.

1. **Does the first release include v2?** Suggested: ship v1 first, then v2 as an export marked experimental, because the bridge replaces hooks inside two other packages.
2. **How is the bridge kept working?** Suggested: narrow peer ranges, a clear error when an expected plugin is missing, and a scheduled CI run against the newest releases.
3. **Virtual entry or explicit option?** Suggested: the virtual entry, with an option as fallback.
4. **Preset or small plugins?** With no entry path and no `environments` block, little config is left, so a single preset looks more attractive than it did at first.
5. **Is the login-check wrapper in the first release?** Suggested: yes. It's small, and the failure is hard to diagnose.
6. **Do we take the `outDir` finding to Discussion 2571?** dai-shi said experiments are helpful. Posting is the user's call.
7. **Package name, npm scope and repo visibility.** `waku-cloudflare` was still free on npm.

## Sources

- Waku: [`static-build.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-plugins/static-build.ts), [`build-metadata.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-plugins/build-metadata.ts), [`combined-plugins.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-plugins/combined-plugins.ts), [`handler.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-rsc/handler.ts), [`cloudflare.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/adapters/cloudflare.ts), [Discussion 2571](https://github.com/wakujs/waku/discussions/2571)
- Cloudflare plugin v2: [`config.ts`](https://github.com/cloudflare/workers-sdk/blob/f6b0459f/packages/vite-plugin-cloudflare/src/plugins/config.ts), [`build-output.ts`](https://github.com/cloudflare/workers-sdk/blob/f6b0459f/packages/vite-plugin-cloudflare/src/plugins/build-output.ts), [`virtual-modules.ts`](https://github.com/cloudflare/workers-sdk/blob/f6b0459f/packages/vite-plugin-cloudflare/src/plugins/virtual-modules.ts)
- Cloudflare docs: [v1 to v2](https://developers.cloudflare.com/workers/vite-plugin/v2-beta/), [`cloudflare.config.ts`](https://developers.cloudflare.com/cf/projects/cloudflare-config/), [test server](https://developers.cloudflare.com/workers/testing/test-server/), [prerendering data sources](https://developers.cloudflare.com/workers/framework-guides/web-apps/tanstack-start/#static-prerendering), [`cf` recommendation](https://developers.cloudflare.com/agent-setup/vibe/), [Vitest plugin rename](https://developers.cloudflare.com/changelog/post/2026-08-19-vitest-plugin/)
