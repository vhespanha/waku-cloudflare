import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { workerEntry } from './waku-cf-v2.ts';
export default defineConfig({
  vite: { plugins: [cloudflare({ viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] }, inspectorPort: false }), workerEntry()] },
});
