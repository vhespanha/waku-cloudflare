// PROTOTYPE. Runs every case of issue 45: `box pnpm check`, or `box pnpm check <case>`.
// Each case gets its own copy of the app in `.check/`, so four can run at once.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const OUT = '.cloudflare/output/v1/workers';
const TOKEN = 'WAKU_INTERNAL_BUILD_TOKEN';
let failed = 0;
const ok = (name, pass, detail = '') => {
  if (!pass) failed++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${!pass && detail ? `\n${detail}` : ''}`);
};
const sh = (cmd, env = {}) => {
  const r = spawnSync('pnpm', ['exec', ...cmd.split(' ')], { env: { ...process.env, ...env }, encoding: 'utf8' });
  return { code: r.status, log: r.stdout + r.stderr };
};
const swap = (file, from, to) => {
  const old = fs.readFileSync(file, 'utf8');
  if (!old.includes(from)) throw new Error(`${file} lacks ${from}`);
  fs.writeFileSync(file, old.replace(from, to));
};
const files = (d) => fs.readdirSync(d, { recursive: true, withFileTypes: true });
const tail = (s) => s.split('\n').slice(-25).join('\n');

const checkOutput = (label, r, distDir = 'dist') => {
  ok(`${label}: build passes`, r.code === 0, tail(r.log));
  if (r.code) return;
  const c = JSON.parse(fs.readFileSync(`${OUT}/default/worker.config.json`, 'utf8'));
  ok(`${label}: main is the user's Worker`, c.manifest.mainModule === 'worker.js');
  ok(`${label}: static page in assets`, fs.readFileSync(`${OUT}/default/assets/about/index.html`, 'utf8').includes('from-var'));
  ok(`${label}: no prerender Worker, no links`, !fs.existsSync(`${OUT}/prerender`) && !files('.cloudflare/output').some((f) => f.isSymbolicLink()));
  ok(`${label}: no token`, !JSON.stringify(c).includes(TOKEN));
  ok(`${label}: static layout pruned`, files(`${OUT}/default/bundle/assets`).filter((f) => f.name.startsWith('_layout')).every((f) => fs.readFileSync(`${f.parentPath}/${f.name}`, 'utf8').startsWith('// Pruned')));
  ok(`${label}: no v1 files left`, ![`${distDir}/server/wrangler.json`, '.wrangler/deploy/config.json', 'wrangler.jsonc'].some((f) => fs.existsSync(f)));
};

const serve = async (label, cmd, port, { dev }) => {
  const p = spawn('pnpm', ['exec', ...cmd.split(' ')], { detached: true });
  let log = '';
  p.stdout.on('data', (d) => (log += d));
  p.stderr.on('data', (d) => (log += d));
  const get = async (path) => {
    const r = await fetch(`http://localhost:${port}${path}`);
    return { status: r.status, text: (await r.text()).replaceAll('<!-- -->', '') };
  };
  try {
    for (let i = 0; i < 100; i++) {
      try { await get('/raw'); break; } catch { await sleep(200); }
    }
    ok(`${label}: custom fetch`, (await get('/raw')).text === 'raw-ok');
    ok(`${label}: WorkerEntrypoint through ctx exports`, (await get('/exports')).text === 'exports=rpc-ok');
    const a = await get('/');
    const b = await get('/');
    const count = (r) => Number(r.text.match(/COUNT=(\d+)/)?.[1]);
    ok(`${label}: Durable Object counts up`, count(b) === count(a) + 1, a.text.slice(0, 400));
    const stamp = (r) => r.text.match(/static-layout=(\d+)/)?.[1];
    ok(`${label}: dynamic page under a static layout`, stamp(a) && (dev || stamp(a) === stamp(b)));
    const more = await get('/more');
    ok(`${label}: Workflow and RPC`, /rpc=rpc-ok flow=string/.test(more.text), more.text.slice(0, 400));
    ok(`${label}: static page`, (await get('/about')).text.includes('static var=from-var'));
    const css = a.text.match(/href="([^"]+\.css[^"]*)"/)?.[1];
    ok(`${label}: static layout's CSS`, css && (await get(css)).status === 200, a.text.slice(0, 600));
    const js = a.text.match(/import\("([^"]+)"\)|src="([^"]+\.js)"/);
    ok(`${label}: client script`, js && (await get(js[1] ?? js[2])).status === 200, a.text.slice(0, 600));
  } catch (e) {
    ok(`${label}: responds`, false, `${e}\n${tail(log)}`);
  } finally {
    process.kill(-p.pid, 'SIGTERM');
    await sleep(500);
  }
};

const mustFail = (label, pattern) => {
  const r = sh('waku build');
  const error = r.log.split('\n').find((l) => /Error/.test(l) && !/^\s+at /.test(l)) ?? '';
  ok(`${label}: build stops`, r.code !== 0 && pattern.test(r.log), tail(r.log));
  console.log(`       ${error.slice(0, 200)}`);
  ok(`${label}: cleaned up`, !fs.existsSync(`${OUT}/prerender`) && !fs.existsSync('wrangler.jsonc') && !fs.existsSync('dist/server/wrangler.json'));
};
const PLUGIN = 'waku-cf-v2.ts';

const cases = {
  async preview() {
    checkOutput('clean build', sh('waku build'));
    await serve('preview', 'vite preview -c vite.preview.config.ts --port 38751 --strictPort', 38751, { dev: false });
    const deploy = sh('cf deploy --prebuilt --dry-run');
    ok('cf deploy --prebuilt --dry-run', deploy.code === 0 && /env\.COUNTER/.test(deploy.log), tail(deploy.log));
    checkOutput('second build', sh('waku build'));
  },
  dev: () => serve('dev', 'waku dev --port 38752', 38752, { dev: true }),
  reverse: () => checkOutput('plugins in the other order', sh('waku build', { REVERSE: '1' })),
  leftovers() {
    // What a v1 build leaves behind, with a real `dist/public`.
    fs.mkdirSync('dist/server', { recursive: true });
    fs.mkdirSync('dist/public/about', { recursive: true });
    fs.mkdirSync('.wrangler/deploy', { recursive: true });
    fs.writeFileSync('dist/public/about/index.html', 'v1');
    fs.writeFileSync('dist/server/wrangler.json', '{"name":"old","main":"worker.js"}');
    fs.writeFileSync('.wrangler/deploy/config.json', '{"configPath":"../../dist/server/wrangler.json"}');
    checkOutput('after a v1 build', sh('waku build'));
    // What a killed build leaves behind.
    fs.mkdirSync('.cloudflare/waku-cloudflare', { recursive: true });
    fs.symlinkSync('/nonexistent', '.cloudflare/waku-cloudflare/public');
    fs.mkdirSync(`${OUT}/prerender`, { recursive: true });
    checkOutput('after a killed build', sh('waku build'));
  },
  dirs() {
    swap('waku.config.ts', 'defineConfig({', "defineConfig({ distDir: 'out', srcDir: 'app',");
    swap('cloudflare.config.ts', './src/', './app/');
    fs.renameSync('src', 'app');
    checkOutput('custom srcDir and distDir', sh('waku build'), 'out');
  },
  wrangler() {
    const mine = '{ "name": "mine", "main": "./src/worker.ts" }\n';
    fs.writeFileSync('wrangler.jsonc', mine);
    const r = sh('waku build');
    ok("user's own wrangler.jsonc: build passes and keeps it", r.code === 0 && fs.readFileSync('wrangler.jsonc', 'utf8') === mine, tail(r.log));
  },
  throws() {
    swap('src/pages/about.tsx', 'return <p>', "throw new Error('boom'); return <p>");
    mustFail('static page throws', /boom/);
  },
  duplicate() {
    // Waku can't see a name inside a promise, so it adds its own plugins too.
    swap('waku.config.ts', '[cf, workerEntry()]', '[cf, Promise.resolve(workerEntry()) as any]');
    mustFail('Waku keeps its own plugin', /Waku kept its own/);
  },
  order() {
    swap(PLUGIN, "enforce: 'post', //", "enforce: 'pre', //");
    mustFail('hook runs before v2 writes its output', /has not written/);
  },
  prerender() {
    swap(PLUGIN, "'prerender')", "'renamed')");
    mustFail('v2 stops reading workers/prerender', /Multiple workers defined/);
  },
  cfplugins() {
    swap(PLUGIN, 'p.name.startsWith(CF)', "p.name.startsWith('renamed')");
    mustFail('Cloudflare renamed its plugins', /found none of Cloudflare/);
  },
  virtual() {
    swap(PLUGIN, "'virtual:cloudflare/worker-entry'", "'virtual:cloudflare/renamed'");
    mustFail('virtual entry renamed', /virtual:cloudflare\/renamed/);
  },
};

const only = process.env.CHECK_CASE;
if (only) {
  await cases[only]();
  process.exit(failed ? 1 : 0);
}
const self = fileURLToPath(import.meta.url);
const app = path.dirname(self);
fs.rmSync('.check', { recursive: true, force: true });
const copied = ['src', 'package.json', 'tsconfig.json', 'cloudflare.config.ts', 'waku.config.ts', 'vite.preview.config.ts', PLUGIN];
const queue = process.argv[2] ? process.argv.slice(2) : Object.keys(cases);
const bad = [];
const start = Date.now();
await Promise.all(Array.from({ length: 4 }, async () => {
  for (let name; (name = queue.shift()); ) {
    const cwd = path.join(app, '.check', name);
    fs.mkdirSync(cwd, { recursive: true });
    for (const f of copied) fs.cpSync(path.join(app, f), path.join(cwd, f), { recursive: true });
    fs.symlinkSync(path.join(app, 'node_modules'), path.join(cwd, 'node_modules'));
    const p = spawn(process.execPath, [self], { cwd, env: { ...process.env, CHECK_CASE: name } });
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    if (await new Promise((r) => p.on('close', r))) bad.push(name);
    console.log(`--- ${name}\n${log.trimEnd()}`);
  }
}));
console.log(`\n${bad.length ? `FAILED: ${bad.join(', ')}` : 'all passed'} in ${Math.round((Date.now() - start) / 1000)}s`);
process.exit(bad.length ? 1 : 0);
