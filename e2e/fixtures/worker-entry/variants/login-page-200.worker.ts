import waku from '../src/waku.server';

export { Counter } from '../src/counter';
export { Flow } from '../src/flow';
export { Rpc } from '../src/rpc';

export default {
  async fetch(req, env, ctx) {
    if (req.headers.get('authorization') !== 'Bearer ok') {
      return new Response('login');
    }
    return waku.fetch(req, env, ctx);
  },
} satisfies ExportedHandler<Cloudflare.Env>;
