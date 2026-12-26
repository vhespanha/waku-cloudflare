import { chromium } from 'playwright-core';
import fs from 'node:fs'; import path from 'node:path';
const root = process.env.BROWSERS; // nix eval --raw nixpkgs#playwright-driver.browsers
const find = (d, n) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.name === n && !fs.statSync(p).isDirectory()) return p; if (fs.statSync(p).isDirectory()) { const r = find(p, n); if (r) return r; } } };
const dir = fs.readdirSync(root).find((x) => x.startsWith('chromium_headless_shell') || x.startsWith('chromium-headless'));
const exe = find(path.join(root, dir), 'chrome-headless-shell') ?? find(path.join(root, dir), 'headless_shell');
const b = await chromium.launch({ executablePath: exe });
const p = await b.newPage(); const errs = []; p.on('pageerror', (e) => errs.push(e.message)); p.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
try {
  await p.goto(process.argv[2] + '/act', { waitUntil: 'networkidle' });
  const c = p.getByRole('button', { name: /Count/ }); await c.click(); await p.getByText('Count: 1').waitFor({ timeout: 8000 });
  await p.click('#act'); await p.waitForFunction(() => /ACTION=\d/.test(document.querySelector('#out').textContent), null, { timeout: 8000 });
  const bg = await c.evaluate((e) => getComputedStyle(e).backgroundColor);
  console.log(process.argv[3], 'hydrated,', await p.textContent('#out'), 'bg', bg, 'errors', JSON.stringify(errs).slice(0, 300));
} catch (e) { console.log(process.argv[3], 'FAIL', e.message.slice(0, 300), JSON.stringify(errs).slice(0, 400)); }
await b.close();
