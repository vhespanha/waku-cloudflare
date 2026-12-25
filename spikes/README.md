# Spikes

Throwaway apps from 2026-12-25 that back up the [research notes](../docs/research/2026-12-25-initial-findings.md). Not library code.

| Folder | Shows |
| --- | --- |
| `worker-entry` | Milestone 1: the Worker entry plugin (`waku-cf.ts`). Milestone 3: `wd.sh` serves the build with plain `workerd` |
| `auxiliary-workers` | A second Worker, built before Waku's static generation |
| `vite-plugin-v2` | Milestone 2: fails on purpose, because v2 wants a `cloudflare.config.ts` |
| `v2-bridge` | Milestone 2: v2 working from outside Waku. `waku build`, then `vite preview -c vite.preview.config.ts` |
| `virtual-entry` | Milestone 1 without an entry option, through `virtual:cloudflare/worker-entry` |
| `workerd-self-host` | Milestone 3: KV, R2, D1, queues, Workflows and restarts. `waku build`, `node mkwd.mjs`, then the `workerd serve` command in the [research notes](../docs/research/2026-12-25-initial-findings.md#the-config-file-workerd-needs) |
| `browser-check` | Playwright script for hydration and server actions. Needs `playwright-core`, `BROWSERS`, and an app with the `/act` page described in the research notes |

`worker-entry/harness.test.mjs` tests the build with Wrangler's `createTestHarness` (`node --test harness.test.mjs`).

In a shell with Node 24 and pnpm, inside a folder:

```sh
pnpm install
./run.sh "label" 38721   # build, then probe wrangler dev (this port) and waku dev (the next one)
bash wd.sh               # worker-entry only, after run.sh; uses ports 38761-38764
```

In `wd.sh`, only the `nobundle` case is expected to work on NixOS. `generated` is always refused.
