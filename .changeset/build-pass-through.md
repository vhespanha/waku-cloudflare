---
'waku-cloudflare': patch
---

`waku build` generates static pages when the custom `fetch` has a login check. The deployed Worker is unchanged, and the build stops if `main` would be left on the wrong entry.
