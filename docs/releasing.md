# Releasing

A release needs the user twice: to ask for the merge of the release PR, and to approve the version on npm. `.github/workflows/release.yml` does the rest.

## Make a release

1. On a branch, run `nix develop -c pnpm changeset version`. It turns the changesets into the new version and its `CHANGELOG.md` entry.
2. Open the release PR. Compare the entry with the commits since the last release, and check that no user-visible change is missing.
3. Merge it, only at the user's explicit request. The merge starts the workflow:
   1. It stops if `CHANGELOG.md` has no entry for the version, or if the version is on npm.
   2. It packs the library once and tests that file on every version set.
   3. Meanwhile it waits up to 30 minutes for the [test Worker](test-worker.md)'s check on the same commit. A failed or missing check stops the release.
   4. It stages the tested file with `npm stage publish`.
4. The user approves the version with 2FA, in the package's "Staged Packages" tab on npmjs.com or with `npm stage list waku-cloudflare` and `npm stage approve <stage-id>`.
5. Within a day, `daily.yml` tags the version. To tag it now: `gh workflow run daily.yml`.

## When a release fails

- **A fluke:** re-run the failed jobs with `gh run rerun <run-id> --failed`. If the test Worker's check failed, first select **Retry build** on the build in Cloudflare. GitHub allows a re-run for 30 days, always on the same commit.
- **A bug:** merge a fix that also changes the pending version's entry in `CHANGELOG.md`. That starts the workflow again, under the same number. Don't add a changeset for it.
- **Already staged:** npm holds one staged file per version. Before staging the same number again, the user rejects the old one with `npm stage reject <stage-id>`.
- **Nothing published yet:** don't reject the package's only staged version. When we did, npm unpublished the `0.0.0-stage` placeholder too, and blocked the name for 24 hours. Approve the first release, then reject what is left.
- **npm refuses the login (`ENEEDAUTH`):** the trusted publisher on npm has to match the table below exactly. A new one expires if nothing is published within 2 days.

## Dry run

```sh
gh workflow run release.yml -f deployed-commit=<commit>
```

It runs every step, but ends with `npm stage publish --dry-run`, which uploads nothing, although npm prints that the package "has been staged". A run started by hand never stages, also on `main`.

`deployed-commit` is a commit on `main` that deployed the test Worker, so one that changed `.changeset/*` or `CHANGELOG.md`. Leave it out if the newest commit did. Otherwise the run waits 30 minutes for a check that never comes, and fails.

## Settings

The trusted publisher in the package's settings on npm:

| Setting | Value |
| --- | --- |
| Publisher | GitHub Actions |
| Organization or user | `vhespanha` |
| Repository | `waku-cloudflare` |
| Workflow filename | `release.yml` |
| Environment name | `npm` |
| Allowed actions | `npm stage publish` only |

- **Package:** "Require two-factor authentication and disallow tokens".
- **GitHub environment `npm`:** deployments only from the branch `main`. Create it before the first release, because GitHub otherwise creates it without that limit.
- **Provenance:** npm adds it by itself, but only while the repo is public. Without it, `daily.yml` can't tag the version.

## The daily run stopped

GitHub turns off scheduled workflows in a public repo after 60 days without activity. Turn it back on with `gh workflow enable daily.yml`, or under **Actions** > **Daily** > **Enable workflow**.
