# Handoff: a Cloudflare library for Waku

Written 2026-12-25. Replaces the earlier handoff that covered only a Durable Objects plugin.

"Tested" below means run that day in a scratch app: `waku` 1.0.0-rc.7, `@cloudflare/vite-plugin` 1.72.4, `wrangler` 4.177.0, Node 24, Linux. Source references are to `wakujs/waku` `main` at `b930628d`.

## Goal

One standalone library, outside Waku, that removes the friction of running Waku on Cloudflare Workers. The user chose one library over two. Nothing is named, scaffolded or published yet.

| Milestone | What | State |
| --- | --- | --- |
| 1 | Worker entry plugin for `@cloudflare/vite-plugin` v1: Durable Objects, Workflows, `WorkerEntrypoint`, custom `fetch` | Proven in a spike |
| 2 | Find out whether v2 can be supported from outside Waku | Open, with known blockers |
| 3 | Self-hosting on plain `workerd` | Proven in a spike, with limits |
| Later | Other seams, listed below | Two proven, the rest not |

## Why outside Waku

- **Durable Objects**, [Discussion 2568](https://github.com/wakujs/waku/discussions/2568): dai-shi, the maintainer, keeps the documented recipe for now and said it "could also be packaged as a small Vite plugin outside Waku, which would shorten the config".
- **v2**, [Discussion 2571](https://github.com/wakujs/waku/discussions/2571): not planned until after Waku v1. dai-shi said adapters aren't part of core and "you can even publish an ecosystem library to support new plugin", but expects it to be "duplicated work in the end".

Both are suggestions, not a commitment to adopt or link the library.

## Milestone 1: the Worker entry plugin

Today's recipe is the merged [PR 2559](https://github.com/wakujs/waku/pull/2559). Read its [fixture](https://github.com/wakujs/waku/tree/main/e2e/fixtures/cloudflare-durable-objects), its two specs (`e2e/cloudflare-durable-objects.{dev,prd}.spec.ts`) and the "Durable Objects" section of `docs/guides/cloudflare.mdx`.

This spike replaced both hand-written parts of it, and the plugin adds the input itself:

```ts
export const workerEntry = (entry: string): Plugin => ({
  name: 'spike:worker-entry',
  config: () => ({
    environments: { rsc: { build: { rolldownOptions: { input: { worker: entry } } } } },
  }),
  generateBundle: {
    order: 'post',
    handler(_options, bundle) {
      if (this.environment.name !== 'rsc') return;
      const asset = bundle['wrangler.json'];
      if (asset?.type !== 'asset') throw new Error('wrangler.json asset missing');
      const worker = Object.values(bundle).find(
        (c) => c.type === 'chunk' && c.isEntry && c.name === 'worker',
      );
      if (!worker) throw new Error('worker entry chunk missing');
      asset.source = JSON.stringify({ ...JSON.parse(String(asset.source)), main: worker.fileName });
    },
  },
});
```

Tested with it, in both `waku dev` and `waku build` + `wrangler dev`:

- A Durable Object, a Workflow and a `WorkerEntrypoint` exported from `src/worker.ts` all work from pages.
- A custom `fetch` in `src/worker.ts` can answer some routes itself and pass the rest to Waku.
- A static page reads a var at build time.
- `wrangler deploy --dry-run` lists every binding without `--config`.

Also tested:

- **The guide's `environments` block isn't needed** in this app. Without `platform: 'neutral'` and `optimizeDeps`, the build is the same size and dev works from a cold Vite cache. Find out why the guide has it before dropping it: the app was small, and had no Tailwind or React Compiler.
- **`main` can be read from the Wrangler config:** `unstable_readConfig` from `wrangler` returns it as an absolute path. The name says it's unstable.

Constraints from the source:

- Keep Waku's `index` input and `index.js`. Waku's dev server and static build use them, and the Cloudflare plugin asserts that an entry chunk named `index` exists.
- `index.js` must not import the classes: Node loads it for static generation and can't load `cloudflare:workers`.

## Other seams

### Proven, good candidates

1. **A custom `fetch` can break the build.** Waku generates static files by requesting `/__waku_internal_build_static_files` from the built Worker, through the user's own `fetch`. With a login check in front of Waku, `waku build` failed: `Static file build request failed with 401`. The library could offer a wrapper that always passes this request through, or at least document it. The adapter already guards the endpoint with a build token, so a wrapper mustn't weaken that.
2. **Several Workers in one project.** `auxiliaryWorkers` works in `waku dev`, but `waku build` fails with `Could not read file: dist/aux_worker/wrangler.json`, because static generation starts before that Worker is built. Fixed in the spike by a plugin with `buildApp: { order: 'pre' }` that builds every environment other than `client`, `ssr` and `rsc`. Relates to [Discussion 2284](https://github.com/wakujs/waku/discussions/2284), where a user needed "a bunch of extra vite config". Not tested: deploying the pair, or running both under `wrangler dev`.
3. **Config every app has to paste.** One function could wrap `cloudflare({ viteEnvironment, inspectorPort })` and the Worker entry plugin.

### Plausible, not tested for this

4. **Testing.** Vitest can't run Waku's dev pipeline in workerd, but it can load the built Worker through a small entry that also exports the classes (seen in the user's earlier research). A test helper or recipe would fit.
5. **Bindings at build time.** Static pages read local bindings during `waku build`, so a static page that queries D1 or KV would probably see local data, not production data. Check this and Cloudflare's remote bindings first.
6. **`ctx` is rebuilt by the adapter.** It passes Hono only `waitUntil`, `passThroughOnException` and `props: undefined`, so `ctx.props` is lost on the way to middleware. Small, and possibly a Waku fix instead.

### Leave out

- **Cookies:** dai-shi says this belongs in an ecosystem library ([Discussion 2570](https://github.com/wakujs/waku/discussions/2570)), but it isn't specific to Cloudflare.
- **`getEnv()` returning only strings:** `cloudflare:workers` already covers bindings.
- **Already fixed or closed upstream:** the silent deploy redirect (#2561), handlers in dev (#2233), version skew (#2072), the build hanging with an AI binding (#1953), D1 with hot reload (#1975).

## Milestone 2: can v2 work from outside?

Treat this as a time-boxed test, not a promised feature. Known blockers:

- v2 (2.2.3) refuses to start in a project that has `wrangler.jsonc` but no `cloudflare.config.ts`. Tested.
- The suggested `cf migrate` stops with "cf does not support Waku projects yet". Tested. The config has to be written by hand, and deploying with `cf` may be blocked too.
- v2 writes to `.cloudflare/output/v1/workers/default/`, and `waku build` then fails writing `dist/server/__waku_build_metadata.js`. From [PR 2531](https://github.com/wakujs/waku/pull/2531), not re-tested.
- Waku sets each environment's `outDir` itself (`environments.ts`) and runs static generation at a fixed point (`static-build.ts`). PR 2531 says v2 needs both to change.

Next step: hand-write a `cloudflare.config.ts`, then see whether a plugin can override Waku's `outDir` and build order. If not, take the exact hook that's missing to Discussion 2571: dai-shi said experiments are helpful.

An app can't normally install v1 and v2 together. Use separate exports, a peer range that allows both, and a clear error when the installed version is wrong. Split the package only if v2 needs a whole adapter of its own.

## Milestone 3: self-hosting on plain workerd

The user wants this in the library. In [issue 2560](https://github.com/wakujs/waku/issues/2560), dai-shi declined to change the config Waku generates, because Wrangler needs `rules` in it. The library doesn't have to change that file: it can write a second one for `workerd` only.

Tested with `workerd` 2026-12-17, on the milestone 1 build:

- The Cloudflare plugin's `dist/server/wrangler.json` is refused: ``unknown field `configPath` ``.
- A copy cut down to keys `workerd` accepts, with `no_bundle: true` and no `rules`, works. Waku's chunks load without a second bundling step. A Durable Object page counted up across requests, and a static page and a custom `fetch` route worked.

```sh
workerd serve <dir>/wrangler.json --experimental --data-dir=<data> --socket-addr=http=127.0.0.1:8080
```

What the plugin has to do:

- Write the file after the build, into its own directory such as `dist/workerd/`: `workerd` expects the name `wrangler.json` or `wrangler.jsonc`. Rewrite `main` and `assets.directory` relative to it.
- Copy an allowlist of keys, not a blocklist. `workerd` stops at any unknown key, and prints the accepted list in that error.
- **Warn at build time about every binding it drops.** `services` isn't accepted, so the `WorkerEntrypoint` binding was `undefined` and its page returned 500. `ai`, `vectorize` and `hyperdrive` aren't on the accepted list either.

Limits and open points:

- The test ran with `--experimental`, which static assets needed in earlier research.
- Creating a Workflow didn't fail, but nobody checked that one runs to the end.
- `workerd` is only a runtime: TLS, restarts and backups of the data directory are up to the user. Its accepted keys can change between releases, so pin it in tests.
- Not tested here: data surviving a restart, KV, R2, D1, queues, client components, server actions, streaming, or a build without the Cloudflare plugin.
- On NixOS, letting `workerd` bundle by itself failed, because it ran the native `esbuild` binary through Node. `no_bundle: true` avoids that.

## Decisions for the user

- **Name, npm scope, licence and repo location.** Don't put "durable objects" in the name. `waku-cloudflare` returned 404 on npm on 2026-12-25, so it looks free. [`waku-cache`](https://github.com/wakujs/waku-cache) is dai-shi's example of an ecosystem library.
- **Interface:** one preset that wraps `cloudflare()`, or small plugins used next to it. Recommended: small plugins first, then a preset made from them.
- **Worker entry:** read from `main` (recommended, no repeated path) or passed as an option.
- **First release:** recommended scope is milestone 1 plus seam 1, because a custom `fetch` is part of the same feature. Milestone 3 fits a second release: it is small, builds on milestone 1 and doesn't depend on v2, so it can come before milestone 2.

## Before calling a release done

- The copied dev and prd specs pass, plus cases for Workflows, `WorkerEntrypoint` and a custom `fetch`.
- Tested with Waku's own template config (Tailwind, React Compiler), and with client components and server actions. The spike had none of these.
- One real deploy to Cloudflare. Nothing here, the upstream recipe included, has had more than `--dry-run`. Ask the user first.

## Environment and rules

- NixOS, with no global node, npm or pnpm. The dev shell in `/home/vinicius/projects/waku/.nix/flake.nix` works outside that repo too. Copy and adapt it.
- pnpm 11 stops until `pnpm-workspace.yaml` allows build scripts for `esbuild`, `workerd` and `sharp` (`allowBuilds`).
- Install v1 as `@cloudflare/vite-plugin@1`. `latest` is v2.
- Waku is a release candidate and still ships breaking changes. Pin it in tests.
- Commit, push, create a GitHub repo, deploy, publish to npm or post upstream only when the user asks.
- The planning doc links a private repo of the user's. Don't name or link that repo in the new project or upstream.

## Related

- Recipe history: [vhespanha/waku#2](https://github.com/vhespanha/waku/issues/2) (closed)
- Planning doc: https://claude.ai/artifact/RqkFqcgfJpeRf7Fgc4Q1Jr
- Spike apps, with how to run them: [`spikes/`](spikes/README.md)

## Suggested skills

Call these with the Skill tool, in this order:

1. `superpowers:brainstorming`: settle the decisions above before writing code.
2. `mattpocock-skills:codebase-design`: keep the public interface small.
3. `mattpocock-skills:tdd`: build milestone 1 against the copied specs.
4. `mattpocock-skills:prototype`: the time-boxed v2 test.
5. `superpowers:verification-before-completion`: run the release list above.
6. `mattpocock-skills:code-review`: before the first release.

Look up current Vite, Rolldown and Cloudflare docs through `plugin_context7_context7:context7-mcp` before using their APIs.
