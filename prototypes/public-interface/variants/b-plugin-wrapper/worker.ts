import { withBuildPassThrough } from '../lib/worker'; // 'waku-cloudflare/worker'
import waku from './waku.server';

export { Counter } from './counter';
export { Flow, Rpc } from './more';

export default withBuildPassThrough(waku, {
  async fetch(req: any, env: any, ctx: any) {
    if (new URL(req.url).pathname === '/raw') return new Response('raw-ok');
    if (req.headers.get('authorization') !== 'Bearer ok') return new Response('login', { status: 401 });
    return waku.fetch(req, env, ctx);
  },
});
