# Prototype: `waku build` on v2 of the Cloudflare plugin

Throwaway code for [What is the least invasive way to make `waku build` work with v2?](https://github.com/vhespanha/waku-cloudflare/issues/45). Never merged or published.

Tested on `waku` 1.0.0-rc.8, `@cloudflare/vite-plugin` 2.2.3, Vite 8.4.6, `cf` 1.4.0 and Node 24, on Linux.

```sh
box pnpm install
box pnpm check           # every case, about 15 seconds
box pnpm check dev order # only these
```

The plugin is `waku-cf-v2.ts`. It edits no hook inside Waku or Cloudflare's plugin.

1. **Entry:** during a build, the user's Worker becomes the entry named `index`, and Waku's entry is still written to `index.js`. Cloudflare then sets `mainModule` to the user's Worker by itself.
2. **Static generation:** two of Waku's plugins (build metadata and static generation) are supplied by us, from the factories Waku exports, so that they run late enough. Waku then leaves its own out.
3. **Files:** both plugins write through temporary links in `.cloudflare/waku-cloudflare`, which point into v2's output.
4. **Build token:** goes into a temporary copy, `workers/prerender`, which v2's preview prefers during a build. The Worker that gets deployed never holds the token.
5. **Cleanup:** the copy, the links and the Wrangler files Waku writes are removed, also when the build fails.

Not covered: the build pass-through, a real deploy, Windows, older versions, containers and auxiliary Workers. The "after a v1 build" case uses hand-made files, not a real v1 build.
