import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { workerEntry, buildAux } from './waku-cf';
export default defineConfig({ vite: { environments: { rsc: { optimizeDeps: { include: ['hono/tiny'] } }, ssr: { optimizeDeps: { include: ['waku > rsc-html-stream/server'] } } }, plugins: [cloudflare({ viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] }, inspectorPort: false , auxiliaryWorkers: [{ configPath: './aux/wrangler.jsonc' }] }), workerEntry('./src/worker.ts'), buildAux()] } });
