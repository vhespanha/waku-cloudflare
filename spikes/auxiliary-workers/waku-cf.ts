import type { Plugin } from 'vite';
export const workerEntry = (entry: string): Plugin => ({
  name: 'spike:worker-entry',
  config: () => ({ environments: { rsc: { build: { rolldownOptions: { input: { worker: entry } } } } } }),
  generateBundle: { order: 'post', handler(_o, bundle) {
    if (this.environment.name !== 'rsc') return;
    const a = bundle['wrangler.json'];
    if (a?.type !== 'asset') throw new Error('wrangler.json asset missing');
    const w = Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry && c.name === 'worker');
    if (!w) throw new Error('worker entry chunk missing');
    a.source = JSON.stringify({ ...JSON.parse(String(a.source)), main: w.fileName });
  } },
});
export const buildAux = (): Plugin => ({
  name: 'spike:build-aux',
  buildApp: { order: 'pre', async handler(builder) {
    for (const [name, env] of Object.entries(builder.environments)) {
      if (!['client', 'ssr', 'rsc'].includes(name) && !env.isBuilt) { console.log('[spike] building', name, env.config.build.outDir); await builder.build(env); }
    }
  } },
});
