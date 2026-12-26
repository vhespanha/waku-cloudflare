import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { workerEntry } from 'waku-cloudflare';

export default defineConfig({
  vite: {
    plugins: [cloudflare({ inspectorPort: false }), workerEntry()],
  },
});
