import fs from 'node:fs/promises';
import path from 'node:path';
import type { Plugin } from 'vite';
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

  return {
    name: 'waku-cloudflare:worker-entry',
    // The hooks below share the state above.
    sharedDuringBuild: true,
    config: {
      // `cloudflare()` reads `wrangler.json` in its own `config` hook.
      order: 'pre',
      async handler(_config, { command, isPreview }) {
        if (isPreview) {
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
        // Added next to Waku's own `index` input, which Waku and the Cloudflare plugin both need.
        const input = {
          worker: WORKER_ENTRY,
          ...(command === 'build' && { build: BUILD_ENTRY }),
        };
        return { environments: { rsc: { build: { rolldownOptions: { input } } } } };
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
