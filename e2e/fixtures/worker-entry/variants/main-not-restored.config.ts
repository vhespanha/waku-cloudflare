import fs from 'node:fs';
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
        name: 'main-not-restored',
        buildApp: {
          order: 'post',
          async handler() {
            const file = 'dist/server/wrangler.json';
            const config = JSON.parse(fs.readFileSync(file, 'utf8'));
            fs.writeFileSync(file, JSON.stringify({ ...config, main: 'build.js' }));
          },
        },
      },
      workerEntry(),
    ],
  },
});
