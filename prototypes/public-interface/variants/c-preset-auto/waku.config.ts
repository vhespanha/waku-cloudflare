import { defineConfig } from 'waku/config';
import { wakuCloudflare } from './lib'; // 'waku-cloudflare'

export default defineConfig({
  vite: {
    plugins: [wakuCloudflare({ inspectorPort: false })],
  },
});
