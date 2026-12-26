import { WorkerEntrypoint } from 'cloudflare:workers';
import waku from '../src/waku.server';

export { Counter } from '../src/counter';
export { Flow } from '../src/flow';
export { Rpc } from '../src/rpc';

export default class extends WorkerEntrypoint<Cloudflare.Env> {
  override async fetch(req: Request) {
    if (req.headers.get('authorization') !== 'Bearer ok') {
      return new Response('login', { status: 401 });
    }
    return waku.fetch(req, this.env, this.ctx);
  }
}
