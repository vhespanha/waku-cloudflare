// PROTOTYPE for issues 45 (the build) and 46 (the build pass-through). Not library code.
// https://github.com/vhespanha/waku-cloudflare/issues/42
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { type Plugin, preview, type ViteBuilder } from 'vite';
import { unstable_buildMetadataPlugin, unstable_staticBuildPlugin } from 'waku/vite-plugins';

const TOKEN = 'WAKU_INTERNAL_BUILD_TOKEN';
const CF = 'vite-plugin-cloudflare';
// Waku's plugins write to `<distDir>/server` and `<distDir>/public`. We give them this
// directory, where both are links into v2's output. The output itself can't hold links.
const WORKER_ENTRY = 'virtual:cloudflare/worker-entry';
const BUILD_ENTRY = 'virtual:waku-cloudflare/build-entry';
const PROBE = '/__waku_cloudflare_build_entry';
const STAGING = '.cloudflare/waku-cloudflare';

// Waku loads local config files through a module runner that is closed by the time the
// hooks run. A package in node_modules wouldn't need this.
const nativeImport = new Function('u', 'return import(u)') as (u: string) => Promise<any>;

const fail = (what: string): never => {
  throw new Error(`[waku-cloudflare] ${what}`);
};
// The user's classes with Waku's own `fetch`, as on v1 (ADR 0001).
const buildEntryCode = (wakuEntry: string) => `
export * from ${JSON.stringify(WORKER_ENTRY)};
import waku from ${JSON.stringify(wakuEntry)};
const local = ['localhost', '127.0.0.1', '[::1]'];
export default {
  fetch(req, env, ctx) {
    const { hostname, pathname } = new URL(req.url);
    if (!local.includes(hostname)) {
      return new Response('This Waku build did not finish. Run \`waku build\` again.', { status: 503 });
    }
    if (pathname === '${PROBE}') return new Response('build entry');
    return waku.fetch(req, env, ctx);
  },
};
`;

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
  // The build entry only ever runs from the copy, so take it out of the real Worker first.
  const buildEntryFile = path.join(out.bundle, 'build.js');
  const buildEntry = fs.readFileSync(buildEntryFile, 'utf8');
  fs.rmSync(buildEntryFile);
  if (!fs.existsSync(workerConfig)) fail(`Cloudflare's plugin has not written ${workerConfig}`);
  if (readJson(workerConfig).manifest?.mainModule !== 'worker.js') fail('main is not the user Worker');

  // The same module that Waku's plugin imports next.
  const entry = await nativeImport(pathToFileURL(path.join(out.bundle, 'index.js')).href);
  const { srcDir, distDir } = entry.unstable_serverEntry?.buildOptions ?? {};
  if (!srcDir || !distDir) fail('Waku did not report srcDir and distDir');

  const wakuConfig = at(distDir, 'server/wrangler.json');
  const prerender = path.join(path.dirname(out.worker), 'prerender');

  const pending = `${workerConfig}.pending`;
  let usedBuildEntry = false;
  const startPreviewServer = async () => {
    // During a build, v2's preview runs `workers/prerender` instead of `workers/default`.
    // So the token goes in a copy, and the Worker that gets deployed is never edited.
    const token = readJson(wakuConfig).vars?.[TOKEN] ?? fail('Waku passed no build token');
    fs.cpSync(out.worker, prerender, { recursive: true });
    fs.writeFileSync(path.join(prerender, 'bundle/build.js'), buildEntry);
    const config = readJson(workerConfig);
    config.env = { ...config.env, [TOKEN]: { type: 'text', value: token } };
    config.manifest.mainModule = 'build.js';
    fs.writeFileSync(path.join(prerender, 'worker.config.json'), JSON.stringify(config));

    const plugins = builder.config.plugins.filter((p) => p.name.startsWith(CF));
    if (!plugins.length) fail("found none of Cloudflare's plugins");
    const server = await preview({ root, mode: builder.config.mode, configFile: false, plugins }).catch(
      (e) => fail(`could not run the build entry from ${prerender}: ${e.message}`),
    );
    const baseUrl = server.resolvedUrls!.local[0]!;
    // Without this, a login page that answers 200 would give 0 static files and no error.
    const probe = await fetch(new URL(PROBE, baseUrl), { headers: { connection: 'close' } }).then((r) => r.text());
    if (probe !== 'build entry') {
      await server.close();
      fail(`static generation is not using the build entry in ${prerender}`);
    }
    usedBuildEntry = true;
    // Without its config, an unfinished build can't be deployed or previewed.
    fs.renameSync(workerConfig, pending);
    return {
      baseUrl,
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
    if (!usedBuildEntry) fail('static generation did not start our preview server');
    const { manifest, env } = readJson(pending);
    if (manifest.mainModule !== 'worker.js' || env?.[TOKEN]) fail(`${workerConfig} was changed. Don't deploy it`);
    fs.renameSync(pending, workerConfig);
  } catch (e) {
    fs.rmSync(workerConfig, { force: true }); // so that a failed build can't be deployed
    throw e;
  } finally {
    fs.rmSync(pending, { force: true });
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
                    input: { index: WORKER_ENTRY, waku, build: BUILD_ENTRY },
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
      resolveId: (id) => (id === BUILD_ENTRY ? `\0${BUILD_ENTRY}` : undefined),
      load(id) {
        if (id !== `\0${BUILD_ENTRY}`) return;
        return buildEntryCode((this.environment.config.build.rolldownOptions.input as any).waku);
      },
      configResolved(config) {
        if (config.command !== 'build') return;
        // As on v1: `cloudflare()` is missing, or doesn't run the environment that Waku uses.
        if (!config.plugins.some((p) => p.name === CF)) fail('cloudflare() is missing');
        if (!config.environments.rsc?.resolve.conditions.includes('workerd')) {
          fail('cloudflare() does not run the rsc environment');
        }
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
