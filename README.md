# waku-cloudflare

A library that makes [Waku](https://waku.gg) easier to run on Cloudflare Workers: Durable Objects, Workflows, `WorkerEntrypoint` and a custom `fetch`, without hand-written build config.

**Status: in development.** There is no package to install yet. This is a community project, not affiliated with Waku or Cloudflare.

- [Spec](https://github.com/vhespanha/waku-cloudflare/issues/16): what the first release does, and how it is built, tested and published
- [Research](docs/research/2026-12-25-initial-findings.md): what was tested, including for later releases
- [Spikes](spikes/README.md): throwaway apps behind those findings
- [Changelog](CHANGELOG.md)

## Development

With Nix and direnv, run `direnv allow`. With Nix alone, run `nix develop`. Otherwise you need Node 24 and Corepack.

Run `pnpm install`, then the two commands CI runs: `nix flake check` checks the Nix and workflow files, and `nix develop -c pnpm test` lints and builds the library and tests it on the apps in `e2e/fixtures/`.

## License

[MIT](LICENSE)
