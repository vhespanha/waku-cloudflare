# Stability of the internals we would rely on

Researched 2026-12-25 for [issue 4](https://github.com/vhespanha/waku-cloudflare/issues/4). It adds to `2026-12-25-initial-findings.md` and corrects it where noted.

"Tested" means built and run locally that day. "Source" means read in code, git history, published packages or docs, not run. Nothing was deployed. Sources: `wakujs/waku` at `b930628d`, the published `waku` packages from 0.24.0 to 1.0.0-rc.7, and `cloudflare/workers-sdk` at `2e0b1f254`, which is `@cloudflare/vite-plugin` 1.72.4.

## Short answer

- **The virtual entry is the steadiest internal.** Its ID has not changed since it appeared in 1.13.0 (September 2025), and v2 uses the same one. It is undocumented. If it's renamed, the build fails with a clear error.
- **The build token is the youngest.** It exists only in `waku` 1.0.0-rc.6 and rc.7. The check it replaced changed three times in 2026.
- **A build that starts from Waku's `index` does miss the Node globals, and the virtual entry fixes it.** This only matters with `nodejs_compat` and a compatibility date before 2026-03-17.
- **Oldest set with everything needed:** `waku` 1.0.0-rc.6, plugin 1.29.0, `wrangler` 4.74.0, Vite 8.3.7. Tested together.
- **Plugin 1.69.0 can't build a Waku app.** 1.69.1 fixed it. Any supported range has to leave 1.69.0 out.

## Summary

| Internal | First version | Changes since | Documented | If it changes |
| --- | --- | --- | --- | --- |
| `virtual:cloudflare/worker-entry` | plugin 1.13.0 | ID: none. Contents: several | No | Build fails, clear error |
| `wrangler.json` asset and its `main` | first public plugin | How `main` is chosen: once, in 1.13.0 | The file, yes. The asset and hook, no | Build fails, if we check for the asset |
| `rsc` environment | `waku` 0.24.0 | Name: none | By `@vitejs/plugin-rsc`, not by Waku | Our hooks silently do nothing, unless we check |
| `index` input | `waku` 0.24.0 | Key: none. Contents: several | No | Build fails in the Cloudflare plugin or in Waku |
| `dist/server/index.js` | `waku` 0.26.1 | Role: grew in rc.5 | The folder, yes. The file's role, no | Static generation fails |
| Static-build route | `waku` 1.0.0-alpha.4 | Path: none. Its guard: 3 times | No | No effect, if we match on the token |
| Build token (header and variable) | `waku` 1.0.0-rc.6 | None, but only two releases | No | Build fails with a 401 behind a login check |

## `virtual:cloudflare/worker-entry`

- **History (source):** added in 1.13.0 by [PR 10212](https://github.com/cloudflare/workers-sdk/pull/10212), so that `main` can be a package or a virtual module. The ID is the same in all 165 v1 tags from 1.13.0 to 1.72.4, and in 2.2.3.
- **What it generates did change (source):** 1.14.0 merged the Node globals into it ([PR 11166](https://github.com/cloudflare/workers-sdk/pull/11166)), and 1.15.0 added export type detection for development ([PR 11238](https://github.com/cloudflare/workers-sdk/pull/11238)). Neither changes how we'd use it.
- **Documented:** no. The changelog entry for 1.13.0 describes the `main` feature, not the ID (source).
- **If it's renamed (tested):** with a wrong ID under the same prefix, `waku build` stops with `Could not load \0virtual:cloudflare/renamed-entry [...] no plugin handled it via the load hook`.
- **Fallback:** a file path, from `unstable_readConfig` or from an option. **Both lose the Node globals**, because only the virtual module injects them. See [below](#does-waku-miss-the-node-globals).
- **About `unstable_readConfig` (source):** exported since `wrangler` 3.93.0. By default it returns `main` as an absolute path. `preserveOriginalMain` (4.36.0) is needed for a `main` that is a package or virtual module. Cloudflare's docs mention the function only in passing.

## The `wrangler.json` asset and `main`

- **History (source):** the plugin has emitted this file since it was first published. Until 1.12.4, `main` was the first entry chunk found. Since 1.13.0 it is the chunk named `index`, and the build stops with `Expected entry chunk with name "index"` when there is none.
- **Churn (source):** [`output-config.ts`](https://github.com/cloudflare/workers-sdk/blob/2e0b1f254/packages/vite-plugin-cloudflare/src/plugins/output-config.ts) has 17 commits since September 2025. They add fields. None changes the file name or how `main` is chosen.
- **Documented:** the docs promise an output `wrangler.json` that points at the build artifacts and is used by preview and deploy ([migration guide](https://developers.cloudflare.com/workers/vite-plugin/reference/migrating-from-wrangler-dev/)). They don't say it is a bundle asset, or that another plugin can edit it.
- **What we rely on:** the asset being in the bundle when our `generateBundle` runs with `order: 'post'`. This worked on every version below (tested).
- **If it changes:** v2 already writes its config another way. Throw when the asset is missing, as the spikes do. Skipping silently would deploy a Worker without the user's classes.
- **Fallback (source, not tested):** edit `dist/server/wrangler.json` on disk after the `rsc` build. It must happen before static generation, because Waku's preview server reads it.

## The `rsc` environment, `index` and `index.js`

- **`rsc` (source):** the name comes from `@vitejs/plugin-rsc`, whose README uses it throughout. Waku has used it since 0.24.0, its first release on that plugin. Users already type it in `viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] }`, so a rename would break every Waku app on Cloudflare, not only ours.
- **`childEnvironments` (source):** documented, since plugin 1.21.0.
- **`index` input (source):** the key has been there since 0.24.0. Waku's [`environments.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-plugins/environments.ts) sets it, and Waku's own dev server reads `input.index`. It moved from `rollupOptions` to `rolldownOptions` in 1.0.0-alpha.7, with Vite 8 ([PR 1982](https://github.com/wakujs/waku/pull/1982)).
- **Waku's `index` wins (tested):** both packages set `input.index`, and the resolved config has Waku's file. That depends on plugin order. If the order flipped, `index.js` would become the user's Worker and static generation would fail.
- **`index.js` (source):** `dist/server` has been the output folder since 0.26.1. The file's job has changed:
  - 0.27.0 to rc.4: static generation loads a separate `build.js`.
  - rc.5 and later: static generation loads `index.js` and uses its `unstable_serverEntry` export ([PR 2417](https://github.com/wakujs/waku/pull/2417)).
- **What we rely on:** adding an input named `worker` next to `index`. This worked from alpha.7 to rc.7 (tested).
- **Fallback:** none is needed for the name. If Waku drops `index`, take the environment name from the user's `viteEnvironment` and look for the entry chunk by module ID instead of by name.

## The static-build route and build token

Who may call the route has changed three times (source):

| `waku` | Guard on `/__waku_internal_build_static_files` |
| --- | --- |
| alpha.4 ([PR 1943](https://github.com/wakujs/waku/pull/1943)) | None |
| beta.2 ([PR 2105](https://github.com/wakujs/waku/pull/2105)) | Refused when `cf-visitor` is present |
| beta.3 ([PR 2133](https://github.com/wakujs/waku/pull/2133)) | Also needs a loopback hostname |
| rc.6 ([PR 2448](https://github.com/wakujs/waku/pull/2448)) | Token in the header must match the variable. `cf-visitor` still refused |

- **How the token works (source):** the [build enhancer](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/adapters/cloudflare-build-enhancer.ts) makes a random value, writes it into `vars` of `dist/server/wrangler.json`, and restores the file afterwards. It wasn't in the finished `wrangler.json` (tested).
- **Documented:** no. The path can also be changed, through an undocumented adapter option, `internalPathToBuildStaticFiles`. So a pass-through should match on the token, not on the path.
- **Before rc.6 a login check fails silently (tested on rc.5):** the build request gets a 401, the build says `0 files generated` and still exits 0. Static pages are then missing from `dist/public` and are rendered on request instead. Since rc.6 the build stops with `Static file build request failed with 401`.
- **If it changes:** the pass-through stops matching, and the build fails with that 401. It can't open the site: without the variable, the branch is never taken.
- **Fallback:** the user lets the request through by hand. The real fix is upstream: a public helper, or running the static build without going through the user's `fetch`.

## Does Waku miss the Node globals?

**Yes, on older compatibility dates (tested).** The same page listed `process`, `performance`, `console` and related globals in each build, with `waku` 1.0.0-rc.7, plugin 1.72.4 and `nodejs_compat`.

| Date | Entry | Production compared with the virtual entry |
| --- | --- | --- |
| 2025-11-17 | Waku's `index` | 68 of 179 properties differ |
| 2025-11-17 | `./src/worker.ts`, as in Waku's recipe | The same 68 differ |
| 2026-12-17 | Waku's `index` | No difference |

- **What is missing:** `performance.mark`, `measure`, `getEntries`, `timerify` and others, plus the `Performance*` classes. `process` is the runtime's own version instead of Cloudflare's polyfill.
- **Development hides it (tested):** `waku dev` has the globals with any entry, because the plugin always starts from its virtual module there. So `performance.mark()` works in development and would throw in production.
- **The virtual entry fixes it (tested):** production and development then match, apart from `console.createTask`, which differs in every setup.

When it matters (tested by calling the preset that plugin 1.72.4 uses, for every date):

| Compatibility date with `nodejs_compat` | What the plugin injects |
| --- | --- |
| Before 2025-09-21 | `process`, `console`, `performance` |
| 2025-09-21 to 2026-02-18 | `process`, `performance` |
| 2026-02-19 to 2026-03-16 | `performance` |
| 2026-03-17 and later | Nothing: the runtime has them |

- Waku's default config isn't affected: it uses `nodejs_als`, and nothing is injected for that (source). Waku's guide does tell users to switch to `nodejs_compat` when a dependency needs Node APIs. With the default date, 2025-11-17, that puts them in the affected range.
- Plugin 1.29.0 ships an older preset that injects `performance` on every date (tested).
- From 2026-08-04, `nodejs_compat` is on by default ([docs](https://developers.cloudflare.com/workers/configuration/compatibility-flags/)). The plugin knows this since 1.52.0 (source).

## Oldest versions

| Package | Oldest | Why | Checked |
| --- | --- | --- | --- |
| `waku` | 1.0.0-rc.6 | First with the build token | Ran rc.6. rc.5 lacks it: ran, and read in the package |
| `@cloudflare/vite-plugin` v1 | 1.29.0 | First to accept Vite 8 as a peer | Ran 1.29.0. The limit is from package metadata |
| `wrangler` | 4.74.0 | Peer range of plugin 1.29.0 | Ran 4.74.0. The limit is from package metadata |
| Vite | 8.3.7 | `waku` rc.6 depends on `^8.3.7` | Ran 8.3.7. The limit is from package metadata |

What was run, with a Durable Object, a Workflow, a `WorkerEntrypoint`, a static page, and a custom `fetch`. "Login" means the `fetch` answers 401 without credentials, and lets the token through.

| `waku` | Plugin | `wrangler` | Vite | Result |
| --- | --- | --- | --- | --- |
| rc.6 | 1.29.0 | 4.74.0 | 8.3.7 | Pass with login: build, `wrangler dev`, `waku dev` |
| rc.6 | 1.28.0 | 4.73.0 | 8.3.7 | Pass with login: build, `wrangler dev`. Outside the peer range |
| rc.7 | 1.68.0 | 4.157.0 | 8.4.6 | Pass with login: build, `wrangler dev` |
| rc.7 | 1.69.0 | 4.160.0 | 8.4.6 | **Build fails:** `Expected "assets-only" or "workers" plugin config` |
| rc.7 | 1.69.1 | 4.160.0 | 8.4.6 | Pass with login: build, `wrangler dev` |
| rc.7 | 1.72.4 | 4.177.0 | 8.4.6 | Pass without login: build, `wrangler dev`, `waku dev` |
| rc.5 | 1.72.4 | 4.177.0 | 8.4.6 | Pass without login. With login, static pages are silently skipped |
| alpha.7 | 1.29.0 | 4.74.0 | 8.0.0 | Pass without login: build, `wrangler dev` |

- **Without the login pass-through, the Worker entry works as far back as alpha.7,** the first `waku` on Vite 8. Older ones use Vite 7 and `rollupOptions`, and weren't tried.
- **Plugin 1.69.0** broke because Waku starts a preview server with the same plugin instance during the build. [PR 16841](https://github.com/cloudflare/workers-sdk/pull/16841) fixed it in 1.69.1 and added a test for this case that names Waku.
- **Each plugin release raises its `wrangler` peer.** 1.72.4 asks for `^4.176.1`, so the oldest `wrangler` depends on the plugin version.
- **Old sets need old dates:** `wrangler` 4.74.0 ships a March 2026 runtime, so it doesn't know newer compatibility dates (source). These runs used 2025-11-17.

## Corrections to the initial findings

- "A build that starts from Waku's `index` appears to miss" the Node globals: confirmed, but only for compatibility dates before 2026-03-17.
- `unstable_readConfig` or an explicit option is not an equal fallback: it loses those globals.
- The 401 build error exists only since rc.6. Before that the failure was silent.

## Not checked

- A real deploy, or a browser check of client components and server actions on the old versions.
- Every version between the ones listed. Another short-lived break like 1.69.0 could exist.
- `waku` before alpha.7, and Vite 6 or 7.
- Whether real dependencies hit the missing globals. Only a probe page was used.

## Sources

- Waku: [`cloudflare.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/adapters/cloudflare.ts), [`cloudflare-build-enhancer.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/adapters/cloudflare-build-enhancer.ts), [`environments.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-plugins/environments.ts), [`static-build.ts`](https://github.com/wakujs/waku/blob/b930628d/packages/waku/src/lib/vite-plugins/static-build.ts), [Cloudflare guide](https://github.com/wakujs/waku/blob/b930628d/docs/guides/cloudflare.mdx), published packages on [npm](https://www.npmjs.com/package/waku?activeTab=versions)
- Cloudflare plugin 1.72.4: [`virtual-modules.ts`](https://github.com/cloudflare/workers-sdk/blob/2e0b1f254/packages/vite-plugin-cloudflare/src/plugins/virtual-modules.ts), [`output-config.ts`](https://github.com/cloudflare/workers-sdk/blob/2e0b1f254/packages/vite-plugin-cloudflare/src/plugins/output-config.ts), [`cloudflare-environment.ts`](https://github.com/cloudflare/workers-sdk/blob/2e0b1f254/packages/vite-plugin-cloudflare/src/cloudflare-environment.ts), [`nodejs-compat.ts`](https://github.com/cloudflare/workers-sdk/blob/2e0b1f254/packages/vite-plugin-cloudflare/src/nodejs-compat.ts), [changelog](https://github.com/cloudflare/workers-sdk/blob/2e0b1f254/packages/vite-plugin-cloudflare/CHANGELOG.md)
- Docs: [plugin API](https://developers.cloudflare.com/workers/vite-plugin/reference/api/), [output config](https://developers.cloudflare.com/workers/vite-plugin/reference/migrating-from-wrangler-dev/), [compatibility flags](https://developers.cloudflare.com/workers/configuration/compatibility-flags/), [Wrangler API](https://developers.cloudflare.com/workers/wrangler/api/), [`@vitejs/plugin-rsc`](https://github.com/vitejs/vite-plugin-react/tree/main/packages/plugin-rsc)
