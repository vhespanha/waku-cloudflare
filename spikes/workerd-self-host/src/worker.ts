import waku from './waku.server';
export { Counter } from './counter';
export { Rpc, Flow } from './more';
const J = (x: any) => Response.json(x);
export default { ...waku,
  async queue(b: any, env: any) { for (const m of b.messages) await env.KV.put('q', String(m.body)); },
  async fetch(req: any, env: any, ctx: any) {
    const p = new URL(req.url).pathname;
    try {
      if (p === '/raw') return new Response('raw-ok');
      if (p === '/kv') { const v = await env.KV.get('k'); await env.KV.put('k', String(Number(v ?? 0) + 1)); return J({ kv: await env.KV.get('k') }); }
      if (p === '/r2') { await env.R2.put('o', 'r2-body'); return J({ r2: await (await env.R2.get('o')).text() }); }
      if (p === '/d1') { await env.DB.exec('CREATE TABLE IF NOT EXISTS t (n INTEGER)'); await env.DB.prepare('INSERT INTO t VALUES (1)').run(); return J({ d1: (await env.DB.prepare('SELECT count(*) c FROM t').first()).c }); }
      if (p === '/queue') { await env.Q.send('q-ok'); for (let i = 0; i < 20; i++) { const v = await env.KV.get('q'); if (v) return J({ queue: v }); await new Promise((r) => setTimeout(r, 400)); } return J({ queue: 'not delivered in 8s' }); }
      if (p === '/flow') { const i = await env.FLOW.create(); let s: any; for (let n = 0; n < 20; n++) { s = await i.status(); if (s.status === 'complete' || s.status === 'errored') break; await new Promise((r) => setTimeout(r, 250)); } return J({ flow: s }); }
    } catch (e: any) { return J({ error: p + ' ' + e.message }); }
    return waku.fetch(req, env, ctx);
  } };
