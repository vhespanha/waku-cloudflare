import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { workerEntry } from 'waku-cloudflare';

export default defineConfig({
  vite: {
    plugins: [
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        inspectorPort: false,
      }),
      {
        name: 'no-index-input',
        // Runs after Waku's `config` hook, as if Waku had renamed its input. Then the
        // `index` input that `cloudflare()` adds is left.
        config: {
          order: 'post',
          handler(config) {
            const input = config.environments!.rsc!.build!.rolldownOptions!.input as Record<
              string,
              string
            >;
            input.server = input.index!;
            input.index = 'virtual:cloudflare/worker-entry';
          },
        },
      },
      workerEntry(),
    ],
  },
});
