import { test, before, after } from 'node:test'; import assert from 'node:assert/strict';
import { createTestHarness } from 'wrangler';
const server = createTestHarness({ workers: [{ configPath: './dist/server/wrangler.json' }] });
before(() => server.listen()); after(() => server.close());
test('page uses the DO', async () => { const t = await (await server.fetch('/')).text(); assert.match(t, /COUNT=(<!-- -->)?1/); });
test('static page', async () => { const t = await (await server.fetch('/about')).text(); assert.match(t, /from-var/); });
test('custom fetch', async () => { assert.equal(await (await server.fetch('/raw')).text(), 'raw-ok'); });
