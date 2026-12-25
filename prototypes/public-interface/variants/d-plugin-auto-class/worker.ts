import { WorkerEntrypoint } from 'cloudflare:workers';
import waku from './waku.server';

export { Counter } from './counter';
export { Flow, Rpc } from './more';

export default class extends (WorkerEntrypoint as any) {
  async fetch(req: any) {
    if (new URL(req.url).pathname === '/raw') return new Response('raw-ok');
    if (req.headers.get('authorization') !== 'Bearer ok') return new Response('login', { status: 401 });
    return waku.fetch(req, (this as any).env, (this as any).ctx);
  }
}
