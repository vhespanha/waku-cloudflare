# waku-cloudflare

A library that makes [Waku](https://waku.gg) easier to run on Cloudflare Workers: Durable Objects, Workflows, `WorkerEntrypoint` and a custom `fetch`, without hand-written build config.

**Status: planning.** There is no package to install yet, and the name may change. This is a community project, not affiliated with Waku or Cloudflare.

- [Handoff](handoff-waku-cloudflare-library.md): goals, milestones and what has been proven
- [Research](docs/research/2026-12-25-initial-findings.md): newer findings, and the open questions
- [Spikes](spikes/README.md): throwaway apps behind those findings
- [Changelog](CHANGELOG.md)

## Development

With Nix and direnv, run `direnv allow`. With Nix alone, run `nix develop`. Otherwise you need Node 24 and Corepack.

`nix flake check` runs what CI runs.

## License

[MIT](LICENSE)
