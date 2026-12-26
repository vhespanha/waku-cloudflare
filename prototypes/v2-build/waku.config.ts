import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { workerEntry } from './waku-cf-v2';

const cf = cloudflare({
  viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
  inspectorPort: false,
});
// REVERSE=1 checks that the order of the two doesn't matter.
export default defineConfig({
  vite: { plugins: process.env.REVERSE ? [workerEntry(), cf] : [cf, workerEntry()] },
});
