---
'waku-cloudflare': patch
---

`waku dev` and `waku build` stop with a clear error when the setup is wrong: version 2 of `@cloudflare/vite-plugin`, no `cloudflare()`, a `cloudflare()` that doesn't run the `rsc` environment, or no `index` input from Waku.
