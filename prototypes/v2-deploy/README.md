# Prototype: v2 on a real Cloudflare deploy

Throwaway code for [Does the v2 build work on a real Cloudflare deploy?](https://github.com/vhespanha/waku-cloudflare/issues/49). Never merged.

`run.mjs deploy --yes` deploys two public Workers, checks them over HTTP and deletes them, also when a step fails:

1. `waku-v2-deploy-check`: a placeholder, then the app on v1, then the same app on v2. The Durable Object's count has to survive.
2. `waku-v2-deploy-check-fresh`: the app on v2, under a new name.

It stops before doing anything if either name already exists. The Workers hold no real data. The login is a fixed value in this repo.

## Setup

```sh
for v in v1 v2; do cp -r app/src app/public $v/; done
cp -r ../../src v1/lib
cp ../v2-build/waku-cf-v2.ts v2/
(cd v1 && box pnpm install); (cd v2 && box pnpm install)
```

## Run

```sh
# A temporary Cloudflare account that expires after 60 minutes. No login. Accepts Cloudflare's terms.
box node run.mjs deploy --yes --temporary

# Only the first Durable Object reads after new deploys, on v1 and v2 side by side.
box node run.mjs deploy --yes --temporary --first-reads

# Your own account, with a token from the "Edit Cloudflare Workers" template.
CLOUDFLARE_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... box node run.mjs deploy --yes

# Only requests, against a local server.
node run.mjs check http://localhost:38781 v2
```

What the commands printed is in `out/commands.log`.
