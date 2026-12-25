import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'waku/config';
import { v2Bridge } from './waku-cf';
export default defineConfig({ vite: { plugins: [v2Bridge('virtual:cloudflare/worker-entry'), cloudflare({ viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] }, inspectorPort: false })] } });
