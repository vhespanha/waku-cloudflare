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
        name: 'no-wrangler-json',
        generateBundle(_options, bundle) {
          if (this.environment.name === 'rsc') delete bundle['wrangler.json'];
        },
      },
      workerEntry(),
    ],
  },
});
