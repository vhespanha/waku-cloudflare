# Changelog

## 0.1.0

### Minor Changes

- 1da485c: Add `workerEntry()`, a Vite plugin that makes the exports of your `main` file work in `waku dev` and in the built Worker: Durable Objects, Workflows, `WorkerEntrypoint` classes and a custom `fetch`.

### Patch Changes

- 1da485c: `waku build` generates static pages when the custom `fetch` has a login check. The deployed Worker is unchanged, and the build stops if `main` would be left on the wrong entry.
- 1da485c: `waku dev` and `waku build` stop with a clear error when the setup is wrong: version 2 of `@cloudflare/vite-plugin`, no `cloudflare()`, a `cloudflare()` that doesn't run the `rsc` environment, or no `index` input from Waku.
