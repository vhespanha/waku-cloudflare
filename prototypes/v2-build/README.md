# Prototype: `waku build` on v2 of the Cloudflare plugin

Throwaway code for [What is the least invasive way to make `waku build` work with v2?](https://github.com/vhespanha/waku-cloudflare/issues/45) and [How does the build pass-through work on v2?](https://github.com/vhespanha/waku-cloudflare/issues/46). Never merged or published.

Tested on `waku` 1.0.0-rc.8, `@cloudflare/vite-plugin` 2.2.3, Vite 8.4.6, `cf` 1.4.0 and Node 24, on Linux.

```sh
box pnpm install
box pnpm check           # every case, about 35 seconds
box pnpm check dev order # only these
```

The plugin is `waku-cf-v2.ts`. It edits no hook inside Waku or Cloudflare's plugin.

1. **Entry:** during a build, the user's Worker becomes the entry named `index`, and Waku's entry is still written to `index.js`. Cloudflare then sets `mainModule` to the user's Worker by itself.
2. **Static generation:** two of Waku's plugins (build metadata and static generation) are supplied by us, from the factories Waku exports, so that they run late enough. Waku then leaves its own out.
3. **Files:** both plugins write through temporary links in `.cloudflare/waku-cloudflare`, which point into v2's output.
4. **Build token:** goes into a temporary copy, `workers/prerender`, which v2's preview prefers during a build. The Worker that gets deployed never holds the token.
5. **Cleanup:** the copy, the links and the Wrangler files Waku writes are removed, also when the build fails.

## Build pass-through

- **Build entry:** the user's classes with Waku's own `fetch`, as on v1. It is taken out of `workers/default` and only runs from the `workers/prerender` copy, so nothing has to be put back.
- **Probe:** before static generation, we ask the preview server whether the build entry is running. Without this, a login page that answers 200 gives 0 static files and a build that passes.
- **Unfinished builds:** the config of `workers/default` is moved aside during static generation, and removed if it fails. `cf deploy --prebuilt` and `vite preview` then refuse the output.
- **After a killed build:** the copy is left with the token in it, and so is `dist/server/wrangler.json`. The next build removes both. It doesn't remove the root `wrangler.jsonc` that Waku wrote, because by then it looks like the user's.
- **`cf deploy --worker`** picks by Worker name. The copy has the same name as the real Worker, so `cf` refuses to choose. Don't give the copy its own name.
- **503 guard:** the build entry refuses hosts that aren't local. This only matters if someone sets `CLOUDFLARE_VITE_BUILD` for a preview, or deploys the copy by hand.
- **`prerenderWorker`** doesn't work as a second server build. v2 refuses to reuse `rsc` and `ssr`, and Waku fails in any other environment (`'prerender' !== 'rsc'`).

Not covered: a real deploy, Windows, older versions, containers and auxiliary Workers. The "after a v1 build" case uses hand-made files, not a real v1 build.

## If Waku used its own entry key

`waku-own-key.diff` applies to the plugin as of commit `3d95506`. It changes the plugin so that it doesn't use `virtual:cloudflare/worker-entry`. It only works if Waku names its server entry `waku` instead of `index` in `dist/lib/vite-plugins/environments.js`, in the input and in the lookup for dev. With both, 20 of the 21 cases pass on `waku` rc.8 and plugin 2.2.3. The other one, `virtual`, renames the virtual entry, so it no longer applies. The build entry is a plain file there, written into the temporary copy after the build. The plugin now does that too, without the Waku change, and all 152 checks pass.
