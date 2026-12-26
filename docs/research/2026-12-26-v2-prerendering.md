# How frameworks prerender with v2, and what Cloudflare promises

Researched 2026-12-26 for [issue 44](https://github.com/vhespanha/waku-cloudflare/issues/44). "v2" is version 2 of `@cloudflare/vite-plugin`.

**Versions:** plugin 2.2.3, `cf` 1.4.0, `@cloudflare/build-output-utils` 1.0.5, `@cloudflare/config` 1.3.1, `@cloudflare/test-server` 0.3.2, `@astrojs/cloudflare` 15.0.0, `@react-router/dev` 8.5.5, `@tanstack/start-plugin-core` 1.173.3, `waku` 1.0.0-rc.8.

"Source" means read in code, changelogs or pull requests. "Documented" means Cloudflare's or the framework's docs say it. **Nothing here was run.** Links go to the commits I read, the head of each repository that day. I also checked that the published packages contain the hooks and options described.

## Short answer

- **There is a supported pattern.** Prerender in a Vite `buildApp` hook with `order: 'post'`, in a plugin with `enforce: 'post'`. By then v2 has written its Build Output. Start a Vite preview server, request the pages, and write them to the resolved `outDir` of the `client` environment.
- **React Router and TanStack Start do exactly this,** and Cloudflare's own prerendering test does too. Astro gets the same order through its own build.
- **Waku can't follow it from the outside without changing its hooks.** Its static-generation hook has no `order`, so it runs before v2's, and it writes to `dist`. Both are small changes in Waku.
- **v2 has a stable `prerenderWorker` option:** a second Worker used only for prerendering. It is Cloudflare's version of our build entry, but it needs its own Vite environment, which may not fit Waku.
- **v2, the config format and Build Output v1 are stable releases** with a semver promise. The virtual entry is still undocumented, and `@cloudflare/test-server` is experimental.
- **v1 has no published end date.** `cf migrate` still refuses Waku.

## Who supports v2

| Framework | Supports v2? | Evidence |
| --- | --- | --- |
| Astro | Yes, and only v2, since `@astrojs/cloudflare` 15.0.0 | [Changelog](https://github.com/withastro/astro/blob/828cedfc8053dff8adc671cd2b62734de5cfa228/packages/integrations/cloudflare/CHANGELOG.md) (source) |
| React Router | Yes, since `@react-router/dev` 8.5.1 | Changes made for v2 by a `workers-sdk` contributor: PRs [15480](https://github.com/remix-run/react-router/pull/15480) and [15481](https://github.com/remix-run/react-router/pull/15481). Its [v2 test](https://github.com/remix-run/react-router/blob/be57755bccfb62233f3dbf456317a30ceadbe2b0/integration/vite-plugin-cloudflare-v2-test.ts) builds against a beta and doesn't prerender (source) |
| TanStack Start | Cloudflare says yes. TanStack doesn't document it | `cf` [sets it up with v2](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/autoconfig/src/frameworks/tanstack.ts) (source). TanStack's guide and tests still use v1, and following the guide fails on v2 ([issue 9365](https://github.com/TanStack/router/issues/9365), open) |
| Waku | No | `supportsCf: false` in `cf`'s [framework list](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/autoconfig/src/frameworks/all-frameworks.ts) (source) |

- That list also has Next.js, Nuxt 4.7+ and SolidStart 2+ as supported by `cf`. SvelteKit, Vike, Qwik and AnalogJS aren't. I didn't read how those prerender.
- Cloudflare's docs name TanStack Start and React Router v8 as officially supported by the plugin ([docs](https://developers.cloudflare.com/workers/vite-plugin/)).

## The pattern (source)

v2 writes Build Output in a [`buildApp` hook with `order: 'post'`](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/vite-plugin-cloudflare/src/plugins/build-output.ts). That hook also builds any Worker not built yet, such as auxiliary Workers. A plugin with `enforce: 'post'` and the same `order` runs after it.

The order of events:

1. The framework builds its own environments.
2. Cloudflare's hook builds the rest and writes `.cloudflare/output/v1/`.
3. The framework's hook starts `vite.preview()`, which v2 serves from that output, and saves the responses as assets.

Who does it:

| | Hook | Preview server | Output |
| --- | --- | --- | --- |
| [Cloudflare's test](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/vite-plugin-cloudflare/playground/prerendering/vite.config.ts) | `post` + `post` | Loads the config again | `client` `outDir` |
| [React Router](https://github.com/remix-run/react-router/blob/be57755bccfb62233f3dbf456317a30ceadbe2b0/packages/react-router-dev/vite/plugins/prerender.ts) | `post` + `post` | Loads the config again | `client` `outDir` |
| TanStack Start ([hook](https://github.com/TanStack/router/blob/a9c4ee9cd20c339c9af70ab382ba38584d5ee63c/packages/start-plugin-core/src/vite/plugins.ts), [prerender](https://github.com/TanStack/router/blob/a9c4ee9cd20c339c9af70ab382ba38584d5ee63c/packages/start-plugin-core/src/vite/prerender.ts)) | `post` + `post` | Loads the config again | `client` `outDir` |
| [Astro](https://github.com/withastro/astro/blob/828cedfc8053dff8adc671cd2b62734de5cfa228/packages/integrations/cloudflare/src/prerenderer.ts) | Astro's own prerenderer step | New `cloudflare()` instance, no config file | Astro's client folder |

- **React Router's RSC mode uses the same prerender plugin** ([source](https://github.com/remix-run/react-router/blob/be57755bccfb62233f3dbf456317a30ceadbe2b0/packages/react-router-dev/vite/rsc/plugin.ts)). It is also built on `@vitejs/plugin-rsc`, so it is the closest match to Waku. I found no test of that mode with v2.
- **React Router had Waku's two problems,** and fixed them upstream: PR 15480 made it use the resolved `outDir`, and PR 15481 moved prerendering into the post hook. The second says it follows TanStack Start.
- **`outDir` is final in `configResolved`.** v2 sets it early enough for other plugins to read it there ([PR 16736](https://github.com/cloudflare/workers-sdk/pull/16736)).
- **Every one of them starts the preview server with a new `cloudflare()` instance.** None reuses the build's instance. Waku does, because it passes the same plugin objects to its preview server ([`preview.js`, `extra-plugins.js`](https://www.npmjs.com/package/waku/v/1.0.0-rc.8?activeTab=code)). That explains the "output hook can only run once" trap in the initial findings.
- **Files can still be added or changed after v2's hook.** v2 records a "partial" manifest, and [readers complete it](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/build-output-utils/src/read.ts) from the files in `bundle/`. Waku's metadata file and pruning rely on this. Symlinks inside the output are an error.

## The `prerenderWorker` option

A second Worker, built next to the real one and used only while prerendering (source, [`plugin-config.ts`](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/vite-plugin-cloudflare/src/plugin-config.ts)):

- It has its own `entrypoint` and `env`, and can start from the user's config: `config: ({ entryWorkerConfig }) => ({ ...entryWorkerConfig, name: 'prerender', entrypoint, env })`.
- It is written to `workers/prerender`. A preview server started during a build [uses it in place of the real Worker](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/vite-plugin-cloudflare/src/build-output-preview.ts). `cf deploy` takes the `default` Worker unless told otherwise ([source](https://github.com/cloudflare/cf/blob/f608e798af1f7a56e8c495c0c61bff88316c086c/packages/cli/src/lib/build-output.ts)).
- **Status:** the 2.0.0 changelog says it was "stabilized", moving out of `experimental` ([PR 15505](https://github.com/cloudflare/workers-sdk/pull/15505)). The docs only mention its name, in the [migration page](https://developers.cloudflare.com/workers/vite-plugin/v2-beta/).
- **Astro uses it** ([source](https://github.com/withastro/astro/blob/828cedfc8053dff8adc671cd2b62734de5cfa228/packages/integrations/cloudflare/src/index.ts)). React Router and TanStack Start don't: they send requests to the real Worker, so I'd expect a login check in the user's `fetch` to block their prerendering too.

For Waku it could replace the build pass-through, with no request going through the user's `fetch` and no token added to the real Worker's config. Two open points, for [issue 45](https://github.com/vhespanha/waku-cloudflare/issues/45):

- **It needs its own environment names.** v2 stops with `Duplicate Vite environment name` if they overlap with the real Worker's. Waku and its RSC plugin use the fixed names `rsc` and `ssr`, so this may mean building the server code twice, or may not work.
- **Classes must match bindings.** Astro removes Durable Object bindings from this Worker, because its entry doesn't export the user's classes ([test](https://github.com/withastro/astro/blob/828cedfc8053dff8adc671cd2b62734de5cfa228/packages/integrations/cloudflare/test/prerender-durable-object.test.ts)). To keep static pages that use a Durable Object, the entry must export them, as our build entry does.

## What this means for Waku (source)

`waku` 1.0.0-rc.8 differs from the pattern in three places:

| Waku today | The pattern |
| --- | --- |
| The `static-build` and `build-metadata` hooks have no `order`, so they run before v2's | `enforce: 'post'` and `order: 'post'` |
| Writes to `dist/public` and `dist/server` | The resolved `outDir` of each environment |
| Reuses plugin instances for the preview server | A new instance |

- **No Waku option changes any of this.** Something in Waku has to be replaced from outside, or changed upstream.
- **The bridge could be smaller.** The spike replaces three hooks, including Cloudflare's. If only Waku's two hooks move to the post position, v2's hook could run by itself at its normal time. Not tried.
- **The upstream request is easy to justify:** it is what React Router merged. It goes a little further than the initial findings, which only listed the directories.

## What Cloudflare promises

| Part | Status | Source |
| --- | --- | --- |
| Plugin v2 | Stable since 2.0.0, 2026-12-08. `latest` on npm | [Changelog](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/vite-plugin-cloudflare/CHANGELOG.md), [announcement](https://developers.cloudflare.com/changelog/post/2026-12-08-general-availability/) |
| `cloudflare.config.ts` | Stable. `@cloudflare/config` 1.0: breaking changes "only" in a new major version. Fully documented | [Changelog](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/config/CHANGELOG.md), [docs](https://developers.cloudflare.com/cf/projects/cloudflare-config/) |
| `@cloudflare/build-output-utils` | Stable. Same semver promise, "for reading and writing Build Output v1". The README is one line | [Changelog](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/build-output-utils/CHANGELOG.md) |
| Build Output format | Versioned. "Only the `.cloudflare/output/v<N>/` convention is permanent. Everything inside a version directory belongs to that version" | A [code comment](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/build-output-utils/src/paths.ts) |
| Preview mode | `vite preview` runs the Build Output in the Workers runtime: documented. Starting it during a build to prerender: tested by Cloudflare, not documented | [Docs](https://developers.cloudflare.com/workers/vite-plugin/), test above |
| `virtual:cloudflare/worker-entry` | **No promise.** Not in the docs, README or changelog | [Source](https://github.com/cloudflare/workers-sdk/blob/acc1aba9c1f0515ade1b228ed4c7f6ad8480c539/packages/vite-plugin-cloudflare/src/shared.ts) |
| Hook order, plugin names (`vite-plugin-cloudflare:build-output`) | **No promise** | None found |

- **I found no published specification of the Build Output format.** The docs name the directory and the commands that read it. The file layout is only in the source of `build-output-utils`, so use its functions instead of hard-coding paths as the spike does.
- **The virtual entry has another user:** Cloudflare's `vinext` [matches on the same ID](https://github.com/cloudflare/vinext/blob/ff799f9fb63a2cb3af6af8e121f3f4dd177c909a/packages/cloudflare/src/cache/response-store-adapter.ts). That makes a silent rename less likely, but isn't a promise.
- **Some docs still describe v1:** the [plugin API page](https://developers.cloudflare.com/workers/vite-plugin/reference/api/) lists `configPath`, which v2 removed, and leaves out `prerenderWorker`.

## v1

- **No end date or support window found,** in the docs, changelogs or repository.
- **It is maintained.** 1.72.4 came out on 2026-12-23, from a `vite-plugin-v1` branch, under the `latest-1` tag. Cloudflare calls these "v1 maintenance releases" ([PR 17464](https://github.com/cloudflare/workers-sdk/pull/17464)). The recent ones I looked at bring runtime updates and fixes.
- **The general policy is not generous.** Cloudflare's [SDK support policy](https://developers.cloudflare.com/fundamentals/reference/sdk-ecosystem-support-policy/) gives active support only to the latest major version, "unless otherwise stated in the code repository". It doesn't name the Vite plugin, so whether it applies is unclear.

## Testing with `@cloudflare/test-server` (documented)

- **What it does:** `createTestServer({ workers: [{ projectDir: './' }] })` runs a project's Build Output from any Node test runner. It sends requests, triggers scheduled events, inspects Durable Object storage and Workflows, overrides variables and bindings, and captures logs ([docs](https://developers.cloudflare.com/workers/testing/test-server/)).
- **Status:** experimental, "its API may change in minor versions". Pin it.
- **It is the only one of the two for v2:** Wrangler's `createTestHarness()` reads only Wrangler config files ([migration guide](https://developers.cloudflare.com/workers/testing/test-server/migrate-from-create-test-harness/)).
- **Differences that matter for shared tests:** Durable Objects and Workflows are named by export, not binding. An uncaught error is a 500 response, not a rejected promise.
- **It runs only the built Worker,** so it covers neither `waku dev` nor the build itself. Not tried with Waku.

## `cf` and Waku

- **`cf migrate` still refuses Waku (source).** 1.4.0 is the newest version, and its published code has `supportsCf: false` for Waku. The current `workers-sdk` source has the same. The earlier test result still holds.
- **Support has been asked for, not promised.** [`cf` issue 1003](https://github.com/cloudflare/cf/issues/1003), opened on 2026-12-11 by a member of Cloudflare's GitHub organization, asks for Waku, Vike, AnalogJS and Qwik. It is open, with no comments or date. If it lands, `cf init` will write a Waku setup of its own, which could overlap with ours.
- **The refusal only covers setup (source).** It applies when a project has no `cloudflare.config.ts`. With a hand-written one, [`cf build` and `cf deploy`](https://github.com/cloudflare/cf/blob/f608e798af1f7a56e8c495c0c61bff88316c086c/packages/cli/src/lib/autoconfig.ts) skip that check and should run the framework's build command. Not run.
- **`--mode` won't work through `cf`:** only Vite and Astro accept it ([docs](https://developers.cloudflare.com/cf/projects/)).

## Not verified

- Whether the pattern or `prerenderWorker` works with Waku. That is issue 45.
- Prerendering with v2 in React Router and TanStack Start end to end. Their code follows the pattern, but the prerendering tests I found in both repositories use v1.
- Whether `cf build` works on a Waku project.
