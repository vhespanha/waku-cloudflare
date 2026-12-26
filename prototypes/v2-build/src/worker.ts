import { exports } from 'cloudflare:workers';
import waku from './waku.server';
export { Counter } from './counter';
export { Rpc, Flow } from './more';
export default { ...waku, async fetch(req: any, env: any, ctx: any) {
  if (req.headers.get('authorization') !== 'Bearer ok') return new Response('login', { status: 401 });
  const p = new URL(req.url).pathname;
  if (p === '/raw') return new Response('raw-ok');
  if (p === '/exports') return new Response('exports=' + (await (exports as any).Rpc.hello()));
  return waku.fetch(req, env, ctx);
} };
