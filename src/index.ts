import fs from 'node:fs/promises';
import path from 'node:path';
import type { Plugin, PluginOption } from 'vite';
import { errorWithVersions } from './versions.ts';

// Cloudflare's virtual module that follows the user's `main`. It also adds the Node globals
// that `nodejs_compat` needs with older compatibility dates.
const WORKER_ENTRY = 'virtual:cloudflare/worker-entry';
const BUILD_ENTRY = 'virtual:waku-cloudflare/build-entry';

/**
 * The build entry: the user's classes with Waku's own `fetch`. A build killed during static
 * generation leaves `main` on it, and it has no login check, so it only answers local requests.
 */
const buildEntryCode = (wakuEntry: string) => `
export * from ${JSON.stringify(WORKER_ENTRY)};
import waku from ${JSON.stringify(wakuEntry)};

const local = ['localhost', '127.0.0.1', '[::1]'];

export default {
  fetch(req, env, ctx) {
    if (!local.includes(new URL(req.url).hostname)) {
      return new Response('This Waku build did not finish. Run \`waku build\` again.', { status: 503 });
    }
    return waku.fetch(req, env, ctx);
  },
};
`;

async function readConfig(file: string): Promise<{ main?: string }> {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}

// How the errors tell users to add the Cloudflare plugin.
const CLOUDFLARE_CALL =
  "cloudflare({ viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] } })";

// Only version 2 of the Cloudflare plugin has a plugin with this name.
const CLOUDFLARE_V2 = 'vite-plugin-cloudflare:build-output';

async function hasPlugin(option: PluginOption, name: string): Promise<boolean> {
  const plugin = await option;
  if (!plugin) return false;
  if (!Array.isArray(plugin)) return plugin.name === name;
  for (const item of plugin) if (await hasPlugin(item, name)) return true;
  return false;
}

/**
 * Makes everything that the `main` module of the Wrangler config exports work in a Waku app:
 * Durable Objects, Workflows, `WorkerEntrypoint` classes and a custom `fetch`, which can have a
 * login check.
 *
 * Add it next to `cloudflare()` in `waku.config.ts`, in either order.
 */
export function workerEntry(): Plugin {
  let output: { configFile: string; worker: string; build: string } | undefined;
  let usedBuildEntry = false;
  let preview = false;

  return {
    name: 'waku-cloudflare:worker-entry',
    // The hooks below share the state above.
    sharedDuringBuild: true,
    config: {
      // `cloudflare()` reads `wrangler.json` in its own `config` hook, and version 2 throws there.
      order: 'pre',
      async handler({ plugins, root }, { command, isPreview }) {
        preview = !!isPreview;
        if (preview) {
          // Waku's preview server for static generation. Waku saved `wrangler.json` before it
          // started the server, and restores it afterwards, also when static generation fails.
          if (output) {
            const config = await readConfig(output.configFile);
            await fs.writeFile(
              output.configFile,
              JSON.stringify({ ...config, main: output.build }),
            );
            usedBuildEntry = true;
          }
          return;
        }
        if (await hasPlugin(plugins, CLOUDFLARE_V2)) {
          throw errorWithVersions(
            'version 2 of `@cloudflare/vite-plugin` is not supported. Expected version 1. ' +
              'Install it as `@cloudflare/vite-plugin@1`, and keep your Wrangler config.',
            root ?? process.cwd(),
            this.meta.viteVersion,
          );
        }
        // Added next to Waku's own `index` input, which Waku and the Cloudflare plugin both need.
        const input = {
          worker: WORKER_ENTRY,
          ...(command === 'build' && { build: BUILD_ENTRY }),
        };
        return { environments: { rsc: { build: { rolldownOptions: { input } } } } };
      },
    },
    configResolved: {
      order: 'pre',
      handler(config) {
        // A preview only serves what is already built.
        if (preview) return;
        const fail = (message: string) =>
          errorWithVersions(message, config.root, this.meta.viteVersion);

        if (!config.plugins.some((plugin) => plugin.name === 'vite-plugin-cloudflare')) {
          throw fail(
            '`cloudflare()` is missing. Expected it next to `workerEntry()` in the ' +
              `\`vite.plugins\` of your Waku config. Add \`${CLOUDFLARE_CALL}\`, imported from ` +
              '`@cloudflare/vite-plugin`.',
          );
        }
        // Waku always defines `rsc`. `cloudflare()` adds this condition to the environments that
        // it runs, and without `viteEnvironment` it runs one named after the Worker instead.
        const rsc = config.environments.rsc;
        if (!rsc?.resolve.conditions.includes('workerd')) {
          throw fail(
            '`cloudflare()` does not run the `rsc` environment, where Waku runs. ' +
              `Expected \`${CLOUDFLARE_CALL}\` in your Waku config, and \`main\` in your ` +
              'Wrangler config. Add what is missing.',
          );
        }
        // Without Waku's `index` input, the one that `cloudflare()` adds is left.
        const { index } = { ...(rsc.build.rolldownOptions.input as { index?: string }) };
        if (!index || index === WORKER_ENTRY) {
          throw fail(
            "Waku's `index` input is missing from the `rsc` environment. Expected Waku's server " +
              'entry there. Check that no other plugin changes the inputs of the `rsc` ' +
              'environment, and that the versions are ones that waku-cloudflare supports.',
          );
        }
      },
    },
    resolveId(id) {
      return id === BUILD_ENTRY ? `\0${BUILD_ENTRY}` : undefined;
    },
    load(id) {
      if (id !== `\0${BUILD_ENTRY}`) return;
      const input = this.environment.config.build.rolldownOptions.input as { index: string };
      return buildEntryCode(input.index);
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        if (this.environment.name !== 'rsc') return;
        const { root, build } = this.environment.config;
        const fail = (message: string) => errorWithVersions(message, root, this.meta.viteVersion);

        const config = bundle['wrangler.json'];
        if (config?.type !== 'asset') {
          throw fail(
            'wrangler.json is missing from the `rsc` build. ' +
              'Expected `cloudflare()` to write it there. Check that no other plugin removes ' +
              'files of the `rsc` environment.',
          );
        }
        const entry = (name: string, title: string) => {
          const chunk = Object.values(bundle).find(
            (file) => file.type === 'chunk' && file.isEntry && file.name === name,
          );
          if (chunk) return chunk.fileName;
          throw fail(
            `the ${title} is missing from the \`rsc\` build. ` +
              `Expected an entry chunk named \`${name}\`. Check that no other plugin changes ` +
              'the inputs or removes files of the `rsc` environment.',
          );
        };
        output = {
          configFile: path.resolve(root, build.outDir, config.fileName),
          worker: entry('worker', 'Worker entry'),
          build: entry('build', 'build entry'),
        };
        config.source = JSON.stringify({
          ...JSON.parse(String(config.source)),
          main: output.worker,
        });
      },
    },
    buildApp: {
      // After Waku's static generation.
      order: 'post',
      async handler(builder) {
        const fail = (message: string) =>
          errorWithVersions(message, builder.config.root, this.meta.viteVersion);

        if (!output || !usedBuildEntry) {
          throw fail(
            'static generation did not use the build entry, so static pages can be missing. ' +
              "Expected Waku's preview server to run the `config` hook of `workerEntry()`. " +
              'Check that `workerEntry()` is not limited to some commands, and that the versions ' +
              'are ones that waku-cloudflare supports.',
          );
        }
        const { main } = await readConfig(output.configFile);
        if (main !== output.worker) {
          throw fail(
            `\`main\` is not the Worker entry in ${output.configFile}, so don't deploy this ` +
              `build. Expected \`${output.worker}\` and found \`${main}\`. Check that no other ` +
              'plugin changes that file, and that the versions are ones that waku-cloudflare ' +
              'supports.',
          );
        }
      },
    },
  };
}
