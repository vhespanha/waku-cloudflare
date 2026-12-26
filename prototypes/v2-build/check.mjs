// PROTOTYPE. Runs every case of issues 45 and 46: `box pnpm check`, or `box pnpm check <case>`.
// Each case gets its own copy of the app in `.check/`, so four can run at once.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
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

const LOGIN = { authorization: 'Bearer ok' };
const CHECK_LOGIN = "if (req.headers.get('authorization') !== 'Bearer ok') return new Response('login', { status: 401 });";
const FORGED = { 'x-waku-internal-build-token': 'made-up' };
const BUILD_PATH = '/__waku_internal_build_static_files';
// `workers/default` never holds the build entry or the token, whatever state the build is in.
const checkDefault = (label) => {
  const texts = files(`${OUT}/default`).filter((f) => f.isFile() && /worker\.config\.json|\.js$/.test(f.name)).map((f) => fs.readFileSync(`${f.parentPath}/${f.name}`, 'utf8'));
  ok(`${label}: no build entry in workers/default`, !texts.some((t) => t.includes('did not finish')));
  const configs = files(`${OUT}/default`).filter((f) => f.name.startsWith('worker.config.json')).map((f) => fs.readFileSync(`${f.parentPath}/${f.name}`, 'utf8'));
  ok(`${label}: workers/default has the user's main and no token`, configs.every((c) => JSON.parse(c).manifest.mainModule === 'worker.js' && !c.includes(TOKEN)));
};

const checkOutput = (label, r, distDir = 'dist') => {
  ok(`${label}: build passes`, r.code === 0, tail(r.log));
  if (r.code) return;
  const c = JSON.parse(fs.readFileSync(`${OUT}/default/worker.config.json`, 'utf8'));
  ok(`${label}: main is the user's Worker`, c.manifest.mainModule === 'worker.js');
  ok(`${label}: static page in assets`, fs.readFileSync(`${OUT}/default/assets/about/index.html`, 'utf8').includes('from-var'));
  ok(`${label}: no prerender Worker, no links`, !fs.existsSync(`${OUT}/prerender`) && !files('.cloudflare/output').some((f) => f.isSymbolicLink()));
  checkDefault(label);
  ok(`${label}: static layout pruned`, files(`${OUT}/default/bundle/assets`).filter((f) => f.name.startsWith('_layout')).every((f) => fs.readFileSync(`${f.parentPath}/${f.name}`, 'utf8').startsWith('// Pruned')));
  ok(`${label}: no v1 files left`, ![`${distDir}/server/wrangler.json`, '.wrangler/deploy/config.json', 'wrangler.jsonc'].some((f) => fs.existsSync(f)));
};

const start = (cmd, env = {}) => {
  const p = spawn('pnpm', ['exec', ...cmd.split(' ')], { detached: true, env: { ...process.env, ...env } });
  p.exited = new Promise((r) => p.on('exit', r));
  return p;
};
const stop = async (p, signal = 'SIGTERM') => {
  try { process.kill(-p.pid, signal); } catch {}
  await p.exited;
};
const waitFor = async (f, ms = 20_000) => {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    try { if (await f()) return true; } catch {}
  }
  return false;
};

const serve = async (label, cmd, port, { dev }) => {
  const p = start(cmd);
  let log = '';
  p.stdout.on('data', (d) => (log += d));
  p.stderr.on('data', (d) => (log += d));
  const get = async (path, headers = LOGIN) => {
    const r = await fetch(`http://localhost:${port}${path}`, { headers });
    return { status: r.status, text: (await r.text()).replaceAll('<!-- -->', '') };
  };
  try {
    await waitFor(() => get('/raw'));
    ok(`${label}: login check answers before Waku`, (await get('/', {})).status === 401);
    if (!dev) {
      const page = await get('/no-such-page');
      const loggedOut = await get(BUILD_PATH, FORGED);
      const loggedIn = await get(BUILD_PATH, { ...LOGIN, ...FORGED });
      ok(`${label}: made-up build token is a normal request`, loggedOut.status === 401 && page.status === 404 && loggedIn.status === 404, JSON.stringify([loggedOut, page, loggedIn]));
      ok(`${label}: no build entry probe`, (await get('/__waku_cloudflare_build_entry')).status === 404);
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
    await stop(p);
  }
};

const mustFail = (label, pattern) => {
  const r = sh('waku build');
  const error = r.log.split('\n').find((l) => /Error/.test(l) && !/^\s+at /.test(l)) ?? '';
  ok(`${label}: build stops`, r.code !== 0 && pattern.test(r.log), tail(r.log));
  console.log(`       ${error.slice(0, 200)}`);
  if (fs.existsSync(`${OUT}/default/bundle/worker.js`)) checkDefault(label);
  ok(`${label}: no config to deploy`, !fs.existsSync(`${OUT}/default/worker.config.json`));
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
    const d = sh('cf deploy --prebuilt --dry-run');
    ok('static page throws: cf deploy refuses the failed build', d.code !== 0, tail(d.log));
    console.log(`       ${d.log.split('\n').filter((l) => /Build Output|config/.test(l)).join(' ').slice(0, 300)}`);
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
    mustFail('v2 stops reading workers/prerender', /could not run the build entry/);
  },
  cfplugins() {
    swap(PLUGIN, 'p.name.startsWith(CF)', "p.name.startsWith('renamed')");
    mustFail('Cloudflare renamed its plugins', /found none of Cloudflare/);
  },
  async class() {
    fs.writeFileSync('src/worker.ts', `import { WorkerEntrypoint } from 'cloudflare:workers';
import waku from './waku.server';
export { Counter } from './counter';
export { Rpc, Flow } from './more';
export default class extends WorkerEntrypoint { async fetch(req: any) {
  ${CHECK_LOGIN}
  return waku.fetch(req, (this as any).env, (this as any).ctx);
} }`);
    checkOutput('class as the default export', sh('waku build'));
    const p = start('vite preview -c vite.preview.config.ts --port 38753 --strictPort');
    const get = (path, headers = {}) => fetch(`http://localhost:38753${path}`, { headers });
    await waitFor(() => get('/'));
    ok('class: login check', (await get('/')).status === 401);
    ok('class: page after login', /COUNT=/.test((await (await get('/', LOGIN)).text()).replaceAll('<!-- -->', '')));
    await stop(p);
  },
  login200() {
    swap('src/worker.ts', "new Response('login', { status: 401 })", "new Response('login')");
    checkOutput('login page that answers 200', sh('waku build'));
  },
  // v2 ignores the copy and runs `workers/default`, with a login page that answers 200.
  ignored() {
    swap('src/worker.ts', "new Response('login', { status: 401 })", "new Response('login')");
    swap(PLUGIN, 'fs.cpSync(out.worker, prerender', 'delete process.env.CLOUDFLARE_VITE_BUILD;\n    fs.cpSync(out.worker, prerender');
    mustFail('v2 ignores the copy', /not using the build entry/);
    // The same without our probe, to see whether the probe is needed.
    swap(PLUGIN, "if (probe !== 'build entry')", 'if (false)');
    const r = sh('waku build');
    console.log(`       without the probe: exit ${r.code}, ${r.log.match(/\d+ files? generated/)?.[0]}`);
    ok('v2 ignores the copy: silent without the probe', r.code === 0 && /\b0 files generated/.test(r.log), tail(r.log));
  },
  noentry() {
    swap(PLUGIN, "mainModule = 'build.js'", "mainModule = 'worker.js'");
    mustFail('build entry not selected', /not using the build entry/);
  },
  changed() {
    swap(PLUGIN, 'fs.renameSync(workerConfig, pending);', `fs.writeFileSync(pending, fs.readFileSync(workerConfig, 'utf8').replace('"worker.js"', '"index.js"')); fs.rmSync(workerConfig);`);
    const r = sh('waku build');
    ok('main changed during static generation: build stops', r.code !== 0 && /was changed/.test(r.log), tail(r.log));
    ok('main changed during static generation: no config to deploy', !fs.existsSync(`${OUT}/default/worker.config.json`));
  },
  // v2's own option for a Worker used only while prerendering, as a full second server build.
  prerenderworker() {
    fs.writeFileSync('src/prerender.ts', `import waku from './waku.server';
export { Counter } from './counter';
export { Rpc, Flow } from './more';
export default { fetch: (req: any, env: any, ctx: any) => waku.fetch(req, env, ctx) };`);
    const original = fs.readFileSync('waku.config.ts', 'utf8');
    for (const [environments, error] of [
      ["{ name: 'rsc', childEnvironments: ['ssr'] }", /Duplicate Vite environment name: "rsc"/],
      ["{ name: 'prerender', childEnvironments: ['ssr'] }", /Duplicate Vite environment name: "ssr"/],
      ["{ name: 'prerender', childEnvironments: ['prerender_ssr'] }", /'prerender' !== 'rsc'/],
    ]) {
      fs.writeFileSync('waku.config.ts', original.replace('inspectorPort: false,', `inspectorPort: false,
  prerenderWorker: {
    config: ({ entryWorkerConfig: { assets, ...c } }: any) => ({ ...c, name: 'prerender', entrypoint: './src/prerender.ts' }),
    viteEnvironment: ${environments},
  },`));
      const r = sh('waku build');
      ok(`prerenderWorker with ${environments}: fails`, r.code !== 0 && error.test(r.log), tail(r.log));
      console.log(`       ${r.log.match(error)?.[0]}`);
    }
  },
  nocloudflare() {
    swap('waku.config.ts', '[cf, workerEntry()]', '[workerEntry()]');
    mustFail('cloudflare() is missing', /cloudflare\(\) is missing/);
  },
  noenvironment() {
    swap('waku.config.ts', "viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },", '');
    mustFail('viteEnvironment is missing', /does not run the rsc environment/);
  },
  async killed() {
    swap('src/pages/about.tsx', 'return <p>', 'await new Promise((r) => setTimeout(r, 60_000)); return <p>');
    const p = start('waku build');
    let log = '';
    p.stdout.on('data', (d) => (log += d));
    p.stderr.on('data', (d) => (log += d));
    const during = await waitFor(() => fs.existsSync(`${OUT}/default/worker.config.json.pending`) && log.includes('[ssg]'));
    await sleep(300);
    await stop(p, 'SIGKILL');
    ok('killed: in static generation', during && !/files? generated/.test(log), tail(log));
    const left = ['dist', '.wrangler', '.cloudflare/output', '.cloudflare/waku-cloudflare', 'wrangler.jsonc'].filter((f) => fs.existsSync(f));
    console.log(`       left: ${left.join(', ')}`);
    console.log(`       workers/: ${fs.readdirSync(OUT)}; default/: ${fs.readdirSync(`${OUT}/default`)}`);
    const holders = [...files('.cloudflare'), ...(fs.existsSync('dist') ? files('dist') : [])].filter((f) => f.isFile() && f.name.includes('.json') && fs.readFileSync(`${f.parentPath}/${f.name}`, 'utf8').includes(TOKEN)).map((f) => `${f.parentPath}/${f.name}`);
    console.log(`       token in: ${holders.join(', ')}`);
    checkDefault('killed');
    const why = (l) => console.log(`       ${l.split('\n').filter((x) => /Error|error|✘|■|Build Output/.test(x) && !/^\s+at /.test(x)).join(' ').slice(0, 260)}`);
    const refuse = (label, r) => { ok(`killed: ${label} refuses`, r.code !== 0, tail(r.log)); why(r.log); };
    refuse('cf deploy --prebuilt', sh('cf deploy --prebuilt --dry-run'));
    refuse('cf deploy --prebuilt --worker waku-v2', sh('cf deploy --prebuilt --dry-run --worker waku-v2'));
    const pre = start('vite preview -c vite.preview.config.ts --port 38754 --strictPort');
    let out = '';
    pre.stdout.on('data', (d) => (out += d));
    pre.stderr.on('data', (d) => (out += d));
    const code = await Promise.race([pre.exited, sleep(8000).then(() => 'running')]);
    ok('killed: vite preview refuses', code !== 'running' && code !== 0, tail(out));
    why(out);
    await stop(pre);

    // Put the config back, to see what protects the copy apart from the missing config.
    fs.renameSync(`${OUT}/default/worker.config.json.pending`, `${OUT}/default/worker.config.json`);
    const def = sh('cf deploy --prebuilt --dry-run');
    ok('killed, config restored: cf deploy takes workers/default, without the token', def.code === 0 && !def.log.includes(TOKEN), tail(def.log));
    refuse('(config restored) cf deploy --worker waku-v2', sh('cf deploy --prebuilt --dry-run --worker waku-v2'));
    refuse('(config restored) cf deploy --worker prerender', sh('cf deploy --prebuilt --dry-run --worker prerender'));
    fs.writeFileSync('vite.preview.config.ts', fs.readFileSync('vite.preview.config.ts', 'utf8').replace('{ plugins', '{ preview: { allowedHosts: true }, plugins'));
    const get = (host) => new Promise((resolve, reject) => {
      http.get({ host: 'localhost', port: 38754, path: '/', headers: { host } }, (r) => { r.resume(); resolve(r.statusCode); }).on('error', reject);
    });
    const normal = start('vite preview -c vite.preview.config.ts --port 38754 --strictPort');
    await waitFor(() => get('localhost'));
    ok("killed, config restored: vite preview runs the user's Worker", (await get('localhost')) === 401);
    await stop(normal);
    // The only way to run the copy that we know of: the variable v2 sets during a build.
    const forced = start('vite preview -c vite.preview.config.ts --port 38754 --strictPort', { CLOUDFLARE_VITE_BUILD: 'true' });
    await waitFor(() => get('localhost'));
    ok('killed, copy forced: answers locally', (await get('localhost')) === 200);
    ok('killed, copy forced: 503 for another host', (await get('example.com')) === 503);
    await stop(forced);

    fs.writeFileSync('src/pages/about.tsx', fs.readFileSync(path.join(path.dirname(self), 'src/pages/about.tsx')));
    const r = sh('waku build');
    ok('killed: the next build passes and removes the copy', r.code === 0 && !fs.existsSync(`${OUT}/prerender`) && !fs.existsSync(`${OUT}/default/worker.config.json.pending`), tail(r.log));
    checkDefault('killed, next build');
    console.log(`       still left: ${['dist', '.wrangler/deploy', '.cloudflare/waku-cloudflare', 'wrangler.jsonc'].filter((f) => fs.existsSync(f)).join(', ') || 'nothing'}`);
  },
  virtual() {
    swap(PLUGIN, "'virtual:cloudflare/worker-entry'", "'virtual:cloudflare/renamed'");
    mustFail('virtual entry renamed', /virtual:cloudflare\/renamed/);
  },
};

const self = fileURLToPath(import.meta.url);
const only = process.env.CHECK_CASE;
if (only) {
  await cases[only]();
  process.exit(failed ? 1 : 0);
}
const app = path.dirname(self);
fs.rmSync('.check', { recursive: true, force: true });
const copied = ['src', 'package.json', 'tsconfig.json', 'cloudflare.config.ts', 'waku.config.ts', 'vite.preview.config.ts', PLUGIN];
const queue = process.argv[2] ? process.argv.slice(2) : Object.keys(cases);
const bad = [];
const began = Date.now();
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
console.log(`\n${bad.length ? `FAILED: ${bad.join(', ')}` : 'all passed'} in ${Math.round((Date.now() - began) / 1000)}s`);
process.exit(bad.length ? 1 : 0);
