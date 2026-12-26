# Use a separate build entry for the build pass-through

Waku generates static files by sending a request to the built Worker, so a login check in the user's `fetch` breaks the build. We build a second entry with the user's classes and Waku's own `fetch`, and point `main` to it only during static generation. The user's Worker ships unchanged, and we don't read Waku's build token, the newest of its internals.

## Considered options

- **Wrap the user's handler and check the build token:** nothing to swap, but it adds code to every deployed Worker and depends on the token's name and header.
- **A wrapper the user calls in `worker.ts`:** easy to forget, and one more thing to remove when the stopgap is retired.

## Consequences

- A build killed during static generation leaves `main` on the build entry, which has no login check. The build entry therefore answers 503 to any host that isn't local.
- It relies on Waku's preview server running our plugin again, and on Waku restoring `wrangler.json` afterwards.
