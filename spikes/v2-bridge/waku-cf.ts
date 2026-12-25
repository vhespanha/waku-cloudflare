import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';

const OUT = '.cloudflare/output/v1/workers/default';
const WORKER_CONFIG = path.join(OUT, 'worker.config.json');
const META = '__waku_build_metadata.js';
const TOKEN = 'WAKU_INTERNAL_BUILD_TOKEN';
const handlerOf = (h: any) => (typeof h === 'function' ? h : h.handler);
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const link = (target: string, at: string) => {
  if (!fs.existsSync(at)) fs.symlinkSync(path.resolve(target), at);
};

export const v2Bridge = (entry: string): Plugin => {
  let workerFile: string | undefined;
  return {
    name: 'spike:v2-bridge',
    enforce: 'pre',
    config(_c, env) {
      if (!env.isPreview) {
        return { environments: { rsc: { build: { rolldownOptions: { input: { worker: entry } } } } } };
      }
      // Waku writes its one-time build token to dist/server/wrangler.json. Pass it on.
      const token = readJson('dist/server/wrangler.json').vars?.[TOKEN];
      const c = readJson(WORKER_CONFIG);
      if (token) c.env = { ...c.env, [TOKEN]: { type: 'text', value: token } };
      fs.writeFileSync(WORKER_CONFIG, JSON.stringify(c));
    },
    writeBundle(_o, bundle) {
      if (this.environment.name !== 'rsc') return;
      workerFile = Object.values(bundle).find(
        (c) => c.type === 'chunk' && c.isEntry && c.name === 'worker',
      )?.fileName;
    },
    configResolved(config) {
      if (config.command !== 'build') return;
      const find = (n: string) => config.plugins.find((p) => p.name === n) as any;
      const meta = find('waku:vite-plugins:build-metadata');
      const ssg = find('waku:vite-plugins:static-build');
      const out = find('vite-plugin-cloudflare:build-output');
      if (!meta || !ssg || !out) throw new Error('expected plugins missing');
      const writeOutput = handlerOf(out.buildApp);
      const writeMeta = handlerOf(meta.buildApp);
      const generate = handlerOf(ssg.buildApp);

      const copyMeta = () => fs.copyFileSync('dist/server/' + META, path.join(OUT, 'bundle', META));

      // Waku writes to dist/server and dist/public. Point those at v2's directories.
      meta.buildApp = async function (this: any, b: any) {
        fs.mkdirSync('dist/server', { recursive: true });
        fs.writeFileSync('dist/server/wrangler.json', '{}');
        link(path.join(OUT, 'assets'), 'dist/public');
        link(path.join(OUT, 'bundle/assets'), 'dist/server/assets');
        link(path.join(OUT, 'bundle/ssr'), 'dist/server/ssr');
        await writeMeta.call(this, b);
        copyMeta();
      };
      // The nested preview server needs v2's Worker config, so write it first. It also
      // shares this cloudflare() instance and flips it to preview mode, so v2's own
      // hook can't run again afterwards.
      ssg.buildApp = async function (this: any, b: any) {
        await writeOutput.call(this, b);
        const c = readJson(WORKER_CONFIG);
        c.manifest.mainModule = workerFile;
        const clean = JSON.stringify(c, null, 2);
        fs.writeFileSync(WORKER_CONFIG, clean);
        try {
          await generate.call(this, b);
          copyMeta(); // rewritten with the cached static layouts
        } finally {
          fs.writeFileSync(WORKER_CONFIG, clean); // drops the build token
        }
      };
      out.buildApp = () => {};
    },
  };
};
