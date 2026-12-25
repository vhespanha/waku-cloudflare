# Prototype: public interface

Throwaway. Answers [issue 3](https://github.com/vhespanha/waku-cloudflare/issues/3): what a user writes in `waku.config.ts` and `src/worker.ts`.

**Verdict:** variant `a-plugin-auto` with `PASS=entry`, as `workerEntry()` with no options.

| Variant | Shows |
| --- | --- |
| `a-plugin-auto` | One plugin next to `cloudflare()`, plain `worker.ts` |
| `b-plugin-wrapper` | The same plugin, with a wrapper the user calls. Run with `PASS=none` |
| `c-preset-auto` | A preset that wraps `cloudflare()` |
| `d-plugin-auto-class` | `a`, with a `WorkerEntrypoint` class as the default export |

`PASS` picks the build pass-through: `none`, `token` (wraps the user's handler) or `entry` (separate build entry).

In the dev shell:

```sh
pnpm install
PASS=entry ./try.sh a-plugin-auto 38721   # wrangler dev on this port, waku dev on the next
```
