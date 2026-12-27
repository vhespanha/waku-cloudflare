# waku-cloudflare

A library, separate from Waku, for running Waku on Cloudflare Workers. Before planning or writing code, read the spec, [Spec: first release of waku-cloudflare](https://github.com/vhespanha/waku-cloudflare/issues/16) (`gh issue view 16`): it holds the scope and the decisions. Read `docs/research/` when working on v2, `workerd` or Waku's build internals. Where they differ, the spec wins. For v2 of the Cloudflare plugin, read [Spec: v2 support in waku-cloudflare](https://github.com/vhespanha/waku-cloudflare/issues/54) (`gh issue view 54`), which wins over both.

## Rules

- `main` only accepts pull requests: create a branch before the first commit.
- Deploying, publishing to npm and posting upstream (`wakujs/waku`, Cloudflare) each need the user's explicit request. The exception is the test Worker, which Workers Builds deploys from `main` (`docs/test-worker.md`). Never deploy it by hand.
- Pin `waku` in tests: release candidates ship breaking changes. Install the v1 Cloudflare plugin as `@cloudflare/vite-plugin@1`, because `latest` is v2.
- `spikes/` is evidence, not library code. Don't import from it.
- Add a changeset (`.changeset/<name>.md`) for user-visible changes: before 1.0, `minor` for breaking changes, `patch` for everything else. `changeset version` turns them into the version and its `CHANGELOG.md` entry.
- After a code review, report every finding as fixed, skipped with a reason, or waiting for the user.
- Merging a release PR (the output of `changeset version`) needs the user's explicit request, because the merge starts the release.

## Environment

Node and pnpm exist only inside the dev shell: use direnv, or `nix develop -c <command>`. CI runs two commands: `nix flake check` and `nix develop -c pnpm test`. Run `pnpm install` first. `pnpm format` fixes formatting.

CI runs the tests once per version set, against the packed library (`.github/workflows/version-sets.yml`). `pnpm test:packed oldest` does the same in a temporary copy. For another Node version, run it in `nix develop .#node22` or `.#node26`.

`daily.yml` tests the newest set (`pnpm version-set newest`) every day and reports a failure in one open issue. If the break is real, publish a patch that supports the new version or excludes it. A separate job in it tags the newest version on npm (`e2e/tag-version.ts`).

## Agent skills

### Issue tracker

Issues and specs live as GitHub issues on `vhespanha/waku-cloudflare`. Read `docs/agents/issue-tracker.md` before any `gh issue` command.

### Triage labels

Default five-role vocabulary. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `GLOSSARY.md` and `docs/adr/` at the root. See `docs/agents/domain.md`.
