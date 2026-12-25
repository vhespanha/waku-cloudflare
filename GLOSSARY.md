# waku-cloudflare

A library that makes Waku easier to run on Cloudflare Workers, by covering what neither Waku nor Cloudflare covers yet.

## Language

**Worker entry**:
The user's module that a Worker starts from, named by `main` in the Wrangler config. It exports the `fetch` handler and any Durable Object, Workflow or `WorkerEntrypoint` classes.
_Avoid_: Server entry, main file

**Build pass-through**:
The rule that Waku's own static-generation request reaches Waku without going through the user's `fetch` logic.
_Avoid_: Login-check wrapper, auth bypass

**Stopgap**:
A feature of this library that exists only until a change in Waku or Cloudflare makes it unnecessary.
_Avoid_: Bridge, polyfill, shim

**v2 bridge**:
The technique that makes Waku build with version 2 of Cloudflare's Vite plugin from outside Waku.
_Avoid_: v2 adapter, "bridge" on its own
