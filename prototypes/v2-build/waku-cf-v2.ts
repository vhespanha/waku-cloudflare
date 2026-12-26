// PROTOTYPE for https://github.com/vhespanha/waku-cloudflare/issues/45. Not library code.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Plugin, preview, type ViteBuilder } from 'vite';
import { unstable_buildMetadataPlugin, unstable_staticBuildPlugin } from 'waku/vite-plugins';

const TOKEN = 'WAKU_INTERNAL_BUILD_TOKEN';
const CF = 'vite-plugin-cloudflare';
// Waku's plugins write to `<distDir>/server` and `<distDir>/public`. We give them this
// directory, where both are links into v2's output. The output itself can't hold links.
const STAGING = '.cloudflare/waku-cloudflare';

// Waku loads local config files through a module runner that is closed by the time the
// hooks run. A package in node_modules wouldn't need this.
const nativeImport = new Function('u', 'return import(u)') as (u: string) => Promise<any>;

const fail = (what: string): never => {
  throw new Error(`[waku-cloudflare] ${what}`);
};
const readJson = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'));
const run = (plugin: any, builder: ViteBuilder) => plugin.buildApp.handler(builder);

/** Where v2 put things, taken from the resolved config and not from fixed paths. */
const outputOf = (builder: ViteBuilder) => {
  const abs = (env: string) =>
    path.resolve(builder.config.root, builder.config.environments[env]!.build.outDir);
  const bundle = abs('rsc');
  const assets = abs('client');
  const worker = path.dirname(bundle);
  if (path.dirname(assets) !== worker) fail(`unexpected output directories: ${bundle}, ${assets}`);
  return { bundle, assets, worker };
};

const link = (target: string, at: string) => {
  fs.rmSync(at, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(at), { recursive: true });
  fs.symlinkSync(target, at, 'junction'); // junctions need no admin rights on Windows
};

async function generateStaticFiles(builder: ViteBuilder, rscBundle: any) {
  const { root } = builder.config;
  const at = (...p: string[]) => path.join(root, ...p);
  const out = outputOf(builder);
  const workerConfig = path.join(out.worker, 'worker.config.json');
  if (!fs.existsSync(workerConfig)) fail(`Cloudflare's plugin has not written ${workerConfig}`);
  if (readJson(workerConfig).manifest?.mainModule !== 'worker.js') fail('main is not the user Worker');

  // The same module that Waku's plugin imports next.
  const entry = await nativeImport(pathToFileURL(path.join(out.bundle, 'index.js')).href);
  const { srcDir, distDir } = entry.unstable_serverEntry?.buildOptions ?? {};
  if (!srcDir || !distDir) fail('Waku did not report srcDir and distDir');

  const wakuConfig = at(distDir, 'server/wrangler.json');
  const prerender = path.join(path.dirname(out.worker), 'prerender');

  const startPreviewServer = async () => {
    // During a build, v2's preview runs `workers/prerender` instead of `workers/default`.
    // So the token goes in a copy, and the Worker that gets deployed is never edited.
    const token = readJson(wakuConfig).vars?.[TOKEN] ?? fail('Waku passed no build token');
    fs.cpSync(out.worker, prerender, { recursive: true });
    const config = readJson(workerConfig);
    config.env = { ...config.env, [TOKEN]: { type: 'text', value: token } };
    fs.writeFileSync(path.join(prerender, 'worker.config.json'), JSON.stringify(config));

    const plugins = builder.config.plugins.filter((p) => p.name.startsWith(CF));
    if (!plugins.length) fail("found none of Cloudflare's plugins");
    const server = await preview({ root, mode: builder.config.mode, configFile: false, plugins });
    return {
      baseUrl: server.resolvedUrls!.local[0]!,
      middlewares: { use: (fn: any) => void server.middlewares.use(fn) },
      close: () => server.close(),
    };
  };

  // Waku's Cloudflare adapter writes Wrangler files that are wrong for v2. It passes its
  // token only through `dist/server/wrangler.json`, so give it one, then remove them all.
  const hadUserConfig = ['json', 'jsonc', 'toml'].some((e) => fs.existsSync(at(`wrangler.${e}`)));
  fs.mkdirSync(path.dirname(wakuConfig), { recursive: true });
  fs.writeFileSync(wakuConfig, '{}');
  try {
    const waku: any = unstable_staticBuildPlugin({ srcDir, distDir: STAGING, startPreviewServer } as any);
    waku.generateBundle.call({ environment: { name: 'rsc', mode: 'build' } }, {}, rscBundle);
    await run(waku, builder);
  } finally {
    fs.rmSync(prerender, { recursive: true, force: true });
    fs.rmSync(at(STAGING), { recursive: true, force: true });
    fs.rmSync(wakuConfig, { force: true });
    fs.rmSync(at('.wrangler/deploy/config.json'), { force: true });
    if (!hadUserConfig) fs.rmSync(at('wrangler.jsonc'), { force: true });
    for (const dir of ['server', '']) {
      try {
        fs.rmdirSync(at(distDir, dir)); // only when empty
      } catch {}
    }
  }
}

export const workerEntry = (): Plugin[] => {
  let rscBundle: any;
  // Waku leaves out its own plugin when ours has the same name, so take the names from Waku.
  const metadata: any = unstable_buildMetadataPlugin({ distDir: STAGING } as any);
  const staticBuildName = unstable_staticBuildPlugin({} as any).name;
  return [
    {
      name: 'waku-cloudflare:v2',
      config: {
        order: 'post', // after Waku has set its inputs
        handler(config, env) {
          if (env.command !== 'build' || env.isPreview) return;
          const waku = (config.environments?.rsc?.build?.rolldownOptions?.input as any)?.index;
          if (!waku) fail('the rsc environment has no index input');
          // v2 deploys the entry chunk *named* `index`. Waku imports the *file* `index.js`.
          return {
            environments: {
              rsc: {
                build: {
                  rolldownOptions: {
                    input: { index: 'virtual:cloudflare/worker-entry', waku },
                    output: {
                      entryFileNames: (c) =>
                        c.name === 'index' ? 'worker.js' : c.name === 'waku' ? 'index.js' : '[name].js',
                    },
                  },
                },
              },
            },
          };
        },
      },
      configResolved(config) {
        if (config.command !== 'build') return;
        for (const name of [metadata.name, staticBuildName]) {
          if (config.plugins.filter((p) => p.name === name).length !== 1) fail(`Waku kept its own ${name}`);
        }
      },
    },
    {
      ...metadata,
      buildApp: {
        order: 'post',
        handler(builder: ViteBuilder) {
          const out = outputOf(builder);
          link(out.bundle, path.join(builder.config.root, STAGING, 'server'));
          link(out.assets, path.join(builder.config.root, STAGING, 'public'));
          return run(metadata, builder);
        },
      },
    },
    {
      name: staticBuildName,
      enforce: 'post', // with `order: 'post'`, runs after v2 has written its output
      generateBundle(_o, bundle) {
        if (this.environment.name === 'rsc') rscBundle = bundle;
      },
      buildApp: { order: 'post', handler: (builder) => generateStaticFiles(builder, rscBundle) },
    },
  ];
};
