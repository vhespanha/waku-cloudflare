// PROTOTYPE: throwaway. Stand-in for `waku-cloudflare`. PASS picks the pass-through mechanism.
import fs from 'node:fs';
import { cloudflare, type PluginConfig } from '@cloudflare/vite-plugin';
import type { Plugin } from 'vite';

const USER = 'virtual:cloudflare/worker-entry';
const OURS = 'virtual:waku-cloudflare/';
const CONFIG = 'dist/server/wrangler.json';
const PASS = process.env.PASS ?? 'entry'; // none | token | entry

export const workerEntry = (): Plugin => {
  let index: string;
  let buildMain: string | undefined;
  return {
    name: 'waku-cloudflare:worker-entry',
    enforce: 'pre',
    config(_c, { isPreview }) {
      if (isPreview) {
        // Waku's nested preview server, inside its build-token try/finally: it restores the file.
        if (PASS === 'entry' && buildMain && fs.existsSync(CONFIG)) {
          const c = JSON.parse(fs.readFileSync(CONFIG, 'utf8'));
          fs.writeFileSync(CONFIG, JSON.stringify({ ...c, main: buildMain }));
          console.log('[proto] static generation uses', buildMain);
        }
        return;
      }
      const input: Record<string, string> = { worker: PASS === 'token' ? OURS + 'token' : USER };
      if (PASS === 'entry') input.build = OURS + 'build';
      return { environments: { rsc: { build: { rolldownOptions: { input } } } } };
    },
    configResolved(c) {
      index = (c.environments.rsc?.build.rolldownOptions.input as any)?.index;
    },
    resolveId: (id) => (id.startsWith(OURS) ? '\0' + id : undefined),
    load(id) {
      if (id === '\0' + OURS + 'build')
        // Fails closed: a killed build leaves `main` pointing here, so answer only local requests.
        return `export * from '${USER}'; import waku from ${JSON.stringify(index)};
const local = (req) => ['localhost', '127.0.0.1', '[::1]'].includes(new URL(req.url).hostname);
export default { fetch: (req, env, ctx) => local(req) ? waku.fetch(req, env, ctx) : new Response('Unfinished waku build. Run waku build again.', { status: 503 }) };`;
      if (id === '\0' + OURS + 'token')
        return `export * from '${USER}';
import user from '${USER}'; import waku from ${JSON.stringify(index)};
const isBuild = (req, env) => typeof env.WAKU_INTERNAL_BUILD_TOKEN === 'string' && req.headers.get('x-waku-internal-build-token') === env.WAKU_INTERNAL_BUILD_TOKEN;
export default typeof user === 'function'
  ? class extends user { fetch(req) { return isBuild(req, this.env) ? waku.fetch(req, this.env, this.ctx) : super.fetch(req); } }
  : { ...user, fetch: (req, env, ctx) => (isBuild(req, env) ? waku : user).fetch(req, env, ctx) };`;
    },
    generateBundle: {
      order: 'post',
      handler(_o, bundle) {
        if (this.environment.name !== 'rsc') return;
        const file = (n: string) =>
          Object.values(bundle).find((c) => c.type === 'chunk' && c.isEntry && c.name === n)?.fileName;
        const a = bundle['wrangler.json'];
        if (a?.type !== 'asset' || !file('worker')) throw new Error('wrangler.json or worker chunk missing');
        a.source = JSON.stringify({ ...JSON.parse(String(a.source)), main: file('worker') });
        buildMain = file('build');
      },
    },
  };
};

export const wakuCloudflare = (options: PluginConfig = {}) => [
  cloudflare({ viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] }, ...options }),
  workerEntry(),
];
