# waku-cloudflare

A library that makes Waku easier to run on Cloudflare Workers, by covering what neither Waku nor Cloudflare covers yet.

## Language

**Worker entry**:
The user's module that a Worker starts from, named by `main` in the Wrangler config. It exports the `fetch` handler and any Durable Object, Workflow or `WorkerEntrypoint` classes.
_Avoid_: Server entry, main file

**Build pass-through**:
The rule that Waku's own static-generation request reaches Waku without going through the user's `fetch` logic.
_Avoid_: Login-check wrapper, auth bypass

**Build entry**:
A second entry, used only while Waku generates static files. It has the user's classes but Waku's own `fetch`, and is how the build pass-through works.
_Avoid_: Build Worker, static entry

**Version set**:
The versions of Waku, the Cloudflare plugin, `wrangler` and Vite that the test apps run on together: pinned, oldest or newest.
_Avoid_: Version matrix, test matrix

**Test Worker**:
The permanent, public Worker that Cloudflare deploys from `main` to check the library on the real platform. It is one of the test apps.
_Avoid_: Demo, staging Worker

**Stopgap**:
A feature of this library that exists only until a change in Waku or Cloudflare makes it unnecessary.
_Avoid_: Bridge, polyfill, shim

**v2 bridge**:
The technique that makes Waku build with version 2 of Cloudflare's Vite plugin from outside Waku.
_Avoid_: v2 adapter, "bridge" on its own
