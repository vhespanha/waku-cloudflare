# Internals that v2 support would rely on

Researched 2026-12-26 for [Which internals would v2 support rely on, and how stable are they?](https://github.com/vhespanha/waku-cloudflare/issues/43). "v2" is version 2 of `@cloudflare/vite-plugin`.

**Everything here was read in source. Nothing was run.** The only tested result is the spike's earlier pass on `waku` rc.7 with plugin 2.2.3.

**Compared:** `waku` 1.0.0-rc.6 to rc.8, and the 39 numbered 2.x releases of the plugin (18 `beta.v`, 11 `rc`, 10 stable). The 11 `beta.sha-*` snapshots were skipped. Links point to `waku` rc.8 (`ef7c53a6`) and plugin 2.2.3 (`5ef4788da`).

## Main findings

1. **v2 support probably needs no replaced hooks.** We can supply Waku's static generation plugin ourselves, ordered after Cloudflare's output hook.
2. **Cloudflare's output hook looks stable.** Its name and order haven't changed since the first v2 beta.
3. **rc.8 shouldn't break the spike's approach.**

## Cloudflare plugin

`vite-plugin-cloudflare:build-output` ([source][build-output]) has kept its name and `order: 'post'` since `beta.v.0`. What changed around it, all before or in 2.0.0:

| Release | Change |
| --- | --- |
| `beta.v.4` | The main module comes from the bundle, not Vite's manifest ([PR 16412](https://github.com/cloudflare/workers-sdk/pull/16412)) |
| `beta.v.13` | Output directories are set in `configEnvironment`, with order `post` |
| `beta.v.15` | `builder.buildApp` was removed ([PR 16761](https://github.com/cloudflare/workers-sdk/pull/16761)) |
| `rc.0` | The output path moved from `v0` to `v1` ([PR 16917](https://github.com/cloudflare/workers-sdk/pull/16917)) |
| 2.0.0 | Cleaning the output moved to its own `buildApp` hook, with order `pre` ([PR 17400](https://github.com/cloudflare/workers-sdk/pull/17400)) |

- **`mainModule` needs correcting with any approach.** It is the entry chunk named `index`, which in a Waku app is Waku's entry, without the user's classes.
- **Files added later need no entry.** The manifest is `partial`, and `bundle/` is scanned when it is read.
- **Symlinks inside the output are refused** by the reader ([`build-output-utils`][utils]). The spike's links live in `dist`, so they are fine.
- **The layout is versioned.** Only `.cloudflare/output/v<N>/` is described as permanent. What is inside belongs to that version.

## Waku

| Internal | rc.6 to rc.7 | rc.7 to rc.8 |
| --- | --- | --- |
| [`static-build`][static-build] | Two small changes | Same |
| [`build-metadata`][build-metadata] | Same | Changed |
| [Cloudflare build enhancer][enhancer] | Same | Changed |
| [`environments`][environments] | Same | Same |
| [`waku/vite-plugins`][vite-plugins] exports | Same | Same |

The build token dates from rc.6 ([PR 2448](https://github.com/wakujs/waku/pull/2448)). rc.8 needs Vite `^8.4.4`; rc.6 and rc.7 need `^8.3.7`.

### What rc.8 means for the v2 bridge

- **Metadata file ([PR 2529](https://github.com/wakujs/waku/pull/2529)):** its first version now lists immutable client files. The spike calls Waku's own handler and copies the result, so the list survives. The copy has to happen before static generation, because the second version is written from what the Worker loaded. Only the Node adapter reads the list today.
- **Build enhancer ([PR 2561](https://github.com/wakujs/waku/pull/2561)):** it now warns when `dist/server/wrangler.json` was missing and the user has a Wrangler config. The spike creates that file, so no warning appears. Waku passes the build token only when that file exists.

## Ways in, best first

### 1. Supply Waku's static generation plugin ourselves

This would remove all three hook replacements.

- Waku drops its own plugin when the user supplies one with the same name ([source][combined], [PR 2101](https://github.com/wakujs/waku/pull/2101)). This was added on purpose and has a test, but isn't documented.
- `waku/vite-plugins` exports the factory as `unstable_staticBuildPlugin({ srcDir, distDir, startPreviewServer })`, so nothing has to be copied from it.
- **It needs both `enforce: 'post'` and `buildApp.order: 'post'`** to run after Cloudflare's hook. Without them it would run before anything is built. Cloudflare's own [prerendering playground][playground] uses this pattern.
- **`startPreviewServer` has to be ours.** Waku's `runPreviewServer` isn't exported, and the factory throws without one. It is about ten lines around Vite's public `preview()`. Writing our own also lets us choose the plugins it runs with, instead of reusing the build's `cloudflare()` instance.
- The metadata plugin can stay. It needs `dist/server` to exist, and its file copied before static generation.

### 2. Edit files after Cloudflare's hook

Needed with any approach: point `mainModule` at v1's build entry during static generation, then at the user's Worker. The build entry might take the token from the request header, so that no secret is written to v2's output. That would skip Waku's own check of the token, so it needs care.

### 3. Not enough alone

- **`distDir`:** Waku always adds `server` and `public`, while v2 wants `bundle` and `assets`.
- **Hook order:** it can't move Waku's existing hook.
- **Build enhancers and a custom adapter:** they run too early.
- **`prerenderWorker`:** it needs its own Vite environment.
- **In reserve:** during a build, v2's preview prefers a `workers/prerender` folder over `default`.

### 4. Replace hooks, as the spike does

The fallback.

## Corrections

- The [initial findings](2026-12-25-initial-findings.md) say that supplying a plugin with the same name "means copying Waku's code". It doesn't, because the factory is exported.
- The [first spec](https://github.com/vhespanha/waku-cloudflare/issues/16) says v2 support replaces hooks inside Waku and the Cloudflare plugin. That may not be needed.
- **Likely bug in the spike:** it makes a link only when nothing is there. After a v1 build `dist/public` is a real folder, so static pages would silently be missing from v2's output. This affects anyone moving from v1.

## Open questions

- Where does our plugin get `srcDir` and `distDir`? `distDir` can probably be read from the `outDir` that Waku sets, before Cloudflare overrides it. No equivalent was found for `srcDir`.
- Waku overwrites pruned chunks in `dist/server` without creating folders. Do we keep the links, or create the folders and copy the files back?
- Waku writes a root `wrangler.jsonc` and `.wrangler/deploy/config.json`, and both are wrong for v2. Without a `cloudflare.config.ts`, the next build stops and tells users to migrate a file they never wrote. Do we remove these files or explain them?

## Not verified

- Anything by running it, including the spike on rc.8.
- How `cf` treats a leftover `.wrangler/deploy/config.json` or `workers/prerender` folder.
- Containers and auxiliary Workers, when static generation runs later.
- Vite 7 with v2.

[build-output]: https://github.com/cloudflare/workers-sdk/blob/5ef4788da/packages/vite-plugin-cloudflare/src/plugins/build-output.ts
[utils]: https://github.com/cloudflare/workers-sdk/tree/5ef4788da/packages/build-output-utils
[playground]: https://github.com/cloudflare/workers-sdk/blob/5ef4788da/packages/vite-plugin-cloudflare/playground/prerendering/vite.config.ts
[static-build]: https://github.com/wakujs/waku/blob/ef7c53a6/packages/waku/src/lib/vite-plugins/static-build.ts
[build-metadata]: https://github.com/wakujs/waku/blob/ef7c53a6/packages/waku/src/lib/vite-plugins/build-metadata.ts
[combined]: https://github.com/wakujs/waku/blob/ef7c53a6/packages/waku/src/lib/vite-plugins/combined-plugins.ts
[environments]: https://github.com/wakujs/waku/blob/ef7c53a6/packages/waku/src/lib/vite-plugins/environments.ts
[vite-plugins]: https://github.com/wakujs/waku/blob/ef7c53a6/packages/waku/src/vite-plugins.ts
[enhancer]: https://github.com/wakujs/waku/blob/ef7c53a6/packages/waku/src/adapters/cloudflare-build-enhancer.ts
