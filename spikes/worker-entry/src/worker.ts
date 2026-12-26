import waku from './waku.server';
export { Counter } from './counter';
export { Rpc, Flow } from './more';
export default { ...waku, async fetch(req, env, ctx) {
  if (new URL(req.url).pathname === '/raw') return new Response('raw-ok');
  return waku.fetch(req, env, ctx);
} };
