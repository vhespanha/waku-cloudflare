import waku from './waku.server';

export { Counter } from './counter';
export { Flow } from './flow';
export { Rpc } from './rpc';

export default {
  async fetch(req, env, ctx) {
    if (req.headers.get('authorization') !== 'Bearer ok') {
      return new Response('login', { status: 401 });
    }
    const { pathname } = new URL(req.url);
    if (pathname === '/own-route') return new Response('answered by the custom fetch');
    if (pathname === '/version') return new Response(env.VERSION.id);
    return waku.fetch(req, env, ctx);
  },
} satisfies ExportedHandler<Cloudflare.Env>;
