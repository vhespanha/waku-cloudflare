# The test Worker

Cloudflare's Workers Builds deploys `e2e/fixtures/worker-entry` to one permanent, public Worker, then checks it over HTTP. If a check fails, the build fails, and so does its check on the commit.

The Worker holds no real data or secrets. Its login check expects a fixed value that is in this repo, so never add a real one.

## Dashboard settings

First create a Worker named `worker-entry` from Cloudflare's "Hello World" template. The app has a service binding to itself, and [Cloudflare says](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/#deployment) that the target of a binding must exist before the deploy. Then connect this repo under **Settings** > **Builds**:

| Setting | Value |
| --- | --- |
| Production branch | `main` |
| Enable Preview Builds (Branch control) | Off |
| Root directory | `e2e/fixtures/worker-entry` |
| Build command | `node ../../test-worker.ts build` |
| Deploy command | `node ../../test-worker.ts deploy` |
| Build watch paths, include | `.changeset/*` and `CHANGELOG.md`, without the default `*` |
| Build watch paths, exclude | None |
| Build variable `SKIP_DEPENDENCY_INSTALL` | `1` |
| Build variable `NODE_VERSION` | `24` |

- **Name:** it must stay `worker-entry`, the `name` in `wrangler.jsonc`.
- **Check on the commit:** it is named `Workers Builds: worker-entry` and comes from the GitHub app `cloudflare-workers-and-pages` (ID 85455). A push that doesn't start a build gets no check.
- **No preview builds:** they can't create a Workflow, and their service bindings call the deployed Worker.
- **`SKIP_DEPENDENCY_INSTALL`:** the build command installs the dependencies itself.
- **pnpm:** needs no setting. Workers Builds reads the version from `packageManager` in the root `package.json`.
- **Extra builds:** Workers Builds ignores the watch paths for a push with no changed files, with 20 or more commits, or with 3,000 or more changed files.

## The commands

Both are in `e2e/test-worker.ts` and refuse to run outside Workers Builds or on another branch.

- **Build:** packs the library, installs that file in the test apps and builds the app.
- **Deploy:** runs `wrangler deploy`, waits up to 3 minutes until the new version answers, then runs the checks. The Workflow check gets three tries of up to 30 seconds.

`e2e/test-worker.spec.ts` tests the deploy command against a local server. The tests can't deploy: `playwright.config.ts` points `wrangler` away from Cloudflare.
