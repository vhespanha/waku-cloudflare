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
      // Vite leaves the plugin out of the preview server.
      { ...workerEntry(), apply: 'build' },
    ],
  },
});
