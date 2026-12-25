// PROTOTYPE: the explicit wrapper, used only by variant b.
export const withBuildPassThrough = (waku: any, handler: any) => ({
  ...waku, ...handler,
  fetch: (req: Request, env: any, ctx: any) =>
    typeof env.WAKU_INTERNAL_BUILD_TOKEN === 'string' &&
    req.headers.get('x-waku-internal-build-token') === env.WAKU_INTERNAL_BUILD_TOKEN
      ? waku.fetch(req, env, ctx)
      : handler.fetch(req, env, ctx),
});
