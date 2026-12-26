import waku from './waku.server';

export { Counter } from './counter';
export { Flow } from './flow';
export { Rpc } from './rpc';

// The README's login setup. The value is public and protects nothing.
export default {
  async fetch(req: any, env: any, ctx: any) {
    if (req.headers.get('authorization') !== 'Bearer ok') return new Response('login', { status: 401 });
    const { pathname } = new URL(req.url);
    if (pathname === '/version') return new Response(env.MY_VAR);
    if (pathname === '/count') {
      // The error itself, which Waku's page hides behind a 500.
      return env.COUNTER.getByName('home').increment().then(
        (n: number) => new Response(`count=${n}`),
        (e: unknown) => new Response(String(e), { status: 500 }),
      );
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const asset = await env.ASSETS.fetch(req);
      if (asset.status !== 404) return asset;
    }
    return (waku as any).fetch(req, env, ctx);
  },
};
