import { defineConfig } from '@playwright/test';

// No test may deploy. This keeps `wrangler` away from Cloudflare and from the user's login.
process.env.CLOUDFLARE_API_BASE_URL = 'http://localhost:1';
process.env.CLOUDFLARE_API_TOKEN = 'no-deploys-from-tests';

export default defineConfig({
  testDir: 'e2e',
  testMatch: '*.spec.ts',
  timeout: 120_000,
  forbidOnly: !!process.env.CI,
});
