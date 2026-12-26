# waku-cloudflare

A library, separate from Waku, for running Waku on Cloudflare Workers. Before planning or writing code, read the spec, [Spec: first release of waku-cloudflare](https://github.com/vhespanha/waku-cloudflare/issues/16) (`gh issue view 16`): it holds the scope and the decisions. Then read the findings in `docs/research/`. Where they differ, the spec wins.

## Rules

- Deploying, publishing to npm and posting upstream (`wakujs/waku`, Cloudflare) each need the user's explicit request.
- Pin `waku` in tests: release candidates ship breaking changes. Install the v1 Cloudflare plugin as `@cloudflare/vite-plugin@1`, because `latest` is v2.
- `spikes/` is evidence, not library code. Don't import from it.
- Add user-visible changes to `CHANGELOG.md` under Unreleased.

## Environment

Node and pnpm exist only inside the dev shell: use direnv, or `nix develop -c <command>`. CI runs two commands: `nix flake check` lints, and `nix develop -c pnpm test` builds, type-checks and runs the tests. Run `pnpm install` first.

`@playwright/test` must stay at the version of `playwright-driver` in nixpkgs, so update it together with `flake.lock`.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues on `vhespanha/waku-cloudflare`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
