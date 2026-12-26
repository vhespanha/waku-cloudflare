import waku from '../src/waku.server';

export { Counter } from '../src/counter';
export { Flow } from '../src/flow';
export { Rpc } from '../src/rpc';

export default {
  async fetch(req, env, ctx) {
    if (req.headers.get('authorization') !== 'Bearer ok') {
      return new Response('login', { status: 401 });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      const asset = await env.ASSETS.fetch(req);
      if (asset.status !== 404) return asset;
    }
    return waku.fetch(req, env, ctx);
  },
} satisfies ExportedHandler<Cloudflare.Env>;
