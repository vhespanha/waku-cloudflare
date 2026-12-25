# Spikes

Throwaway apps from 2026-12-25 that back up `../handoff-waku-cloudflare-library.md`. Not library code.

| Folder | Shows |
| --- | --- |
| `worker-entry` | Milestone 1: the Worker entry plugin (`waku-cf.ts`). Milestone 3: `wd.sh` serves the build with plain `workerd` |
| `auxiliary-workers` | A second Worker, built before Waku's static generation |
| `vite-plugin-v2` | Milestone 2: fails on purpose, because v2 wants a `cloudflare.config.ts` |

In a shell with Node 24 and pnpm, inside a folder:

```sh
pnpm install
./run.sh "label" 38721   # build, then probe wrangler dev (this port) and waku dev (the next one)
bash wd.sh               # worker-entry only, after run.sh; uses ports 38761-38764
```

In `wd.sh`, only the `nobundle` case is expected to work on NixOS. `generated` is always refused.
