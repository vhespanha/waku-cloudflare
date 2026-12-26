import type { Plugin } from 'vite';

// Cloudflare's virtual module that follows the user's `main`. It also adds the Node globals
// that `nodejs_compat` needs with older compatibility dates.
const WORKER_ENTRY = 'virtual:cloudflare/worker-entry';

/**
 * Makes everything that the `main` module of the Wrangler config exports work in a Waku app:
 * Durable Objects, Workflows, `WorkerEntrypoint` classes and a custom `fetch`.
 *
 * Add it next to `cloudflare()` in `waku.config.ts`, in either order.
 */
export function workerEntry(): Plugin {
  return {
    name: 'waku-cloudflare:worker-entry',
    config() {
      // Added next to Waku's own `index` input, which Waku and the Cloudflare plugin both need.
      return {
        environments: {
          rsc: { build: { rolldownOptions: { input: { worker: WORKER_ENTRY } } } },
        },
      };
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        if (this.environment.name !== 'rsc') return;
        const config = bundle['wrangler.json'];
        const worker = Object.values(bundle).find(
          (file) => file.type === 'chunk' && file.isEntry && file.name === 'worker',
        );
        if (config?.type !== 'asset') {
          throw new Error(
            '[waku-cloudflare] wrangler.json is missing from the `rsc` build. ' +
              'Expected `cloudflare()` to write it there. Check that no other plugin removes ' +
              'files of the `rsc` environment.',
          );
        }
        if (!worker) {
          throw new Error(
            '[waku-cloudflare] the Worker entry is missing from the `rsc` build. ' +
              'Expected an entry chunk named `worker`. Check that no other plugin changes ' +
              'the inputs or removes files of the `rsc` environment.',
          );
        }
        config.source = JSON.stringify({
          ...JSON.parse(String(config.source)),
          main: worker.fileName,
        });
      },
    },
  };
}
