# waku-cloudflare

A library, separate from Waku, for running Waku on Cloudflare Workers. Read `handoff-waku-cloudflare-library.md` before planning or writing code: it holds the milestones, tested findings and open decisions. Newer findings are in `docs/research/` and win where the two differ.

## Rules

- Deploying, publishing to npm and posting upstream (`wakujs/waku`, Cloudflare) each need the user's explicit request.
- Pin `waku` in tests: release candidates ship breaking changes. Install the v1 Cloudflare plugin as `@cloudflare/vite-plugin@1`, because `latest` is v2.
- `spikes/` is evidence, not library code. Don't import from it.
- Add user-visible changes to `CHANGELOG.md` under Unreleased.

## Environment

Node and pnpm exist only inside the dev shell: use direnv, or `nix develop -c <command>`. `nix flake check` runs what CI runs.

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues on `vhespanha/waku-cloudflare`. See `docs/agents/issue-tracker.md`.

### Triage labels

Default five-role vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
