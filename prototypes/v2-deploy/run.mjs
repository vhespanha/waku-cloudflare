// PROTOTYPE for https://github.com/vhespanha/waku-cloudflare/issues/49. See README.md.
// `check <url> <v1|v2>` only sends requests. `deploy` needs `--yes`, and deletes what it made.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const NAME = 'waku-v2-deploy-check';
const names = [NAME, `${NAME}-fresh`];
const here = import.meta.dirname;
const [command, ...args] = process.argv.slice(2);
let failed = 0;
const ok = (name, pass, detail = '') => {
  if (!pass) failed++;
  console.log(`${pass ? 'ok  ' : 'FAIL'} ${name}${!pass && detail ? `: ${detail}` : ''}`);
};

const login = { authorization: 'Bearer ok' };
async function check(label, url, version, { workflow = true } = {}) {
  const get = async (p, headers = login) => {
    const r = await fetch(new URL(p, url), { headers, signal: AbortSignal.timeout(30_000) });
    return { status: r.status, body: await r.text() };
  };
  // A new version can take a while to answer, and can alternate with the old one at first.
  let streak = 0, last;
  for (const end = Date.now() + 120_000; streak < 5 && Date.now() < end; ) {
    last = await get('/version').catch((e) => ({ body: String(e) }));
    streak = last.body === version ? streak + 1 : 0;
    await sleep(streak ? 200 : 1000);
  }
  ok(`${label}: ${version} is live`, streak >= 5, `last answer ${last.status} ${last.body.slice(0, 200)}`);
  if (streak < 5) return;
  const count = async () => {
    const r = await get('/');
    const n = Number(/count=(\d+)/.exec(r.body)?.[1]);
    if (Number.isNaN(n)) console.log(`     no count: ${r.status} ${r.body.slice(0, 300)}`);
    return n;
  };
  const first = await count();
  const second = await count();
  ok(`${label}: Durable Object counts up (${first}, ${second})`, second === first + 1);
  const rpc = await get('/rpc');
  ok(`${label}: WorkerEntrypoint`, rpc.body.includes('rpc=hello waku'), rpc.body.slice(0, 200));
  if (workflow) {
    let w;
    for (let i = 0; i < 3; i++) if ((w = await get('/workflow')).body.includes('workflow=complete: hello from the workflow')) break;
    ok(`${label}: Workflow`, w.body.includes('workflow=complete'), w.body.slice(0, 300));
  } else console.log(`skip ${label}: Workflow`);
  const page = (await get('/')).body;
  const js = /\/assets\/[^"']+\.js/.exec(page)?.[0];
  for (const p of ['/', '/static', '/RSC/R/static.txt', '/robots.txt']) {
    const [out, into] = [await get(p, {}), await get(p)];
    ok(`${label}: ${p} is 401 logged out, 200 logged in`, out.status === 401 && into.status === 200, `${out.status}, ${into.status}`);
  }
  ok(`${label}: static page`, (await get('/static')).body.includes(`var=${version}`));
  ok(`${label}: ${js} is public`, js && (await get(js, {})).status === 200);
  const secret = '/__waku_internal_build_static_files';
  const token = { 'x-waku-internal-build-token': 'made-up' };
  const [out, into, unknown] = [await get(secret, token), await get(secret, { ...login, ...token }), await get('/no-such-page')];
  ok(`${label}: made-up build token gets no special treatment`, out.status === 401 && into.status === unknown.status && unknown.status === 404, `${out.status}, ${into.status}, ${unknown.status}`);
  return second;
}

const sh = (dir, cmd, env = {}) =>
  new Promise((done) =>
    execFile('pnpm', ['exec', ...cmd.split(' ')], { cwd: path.join(here, dir), env: { ...process.env, ...env }, maxBuffer: 1e8 }, (e, out, err) => {
      const log = out + err;
      fs.mkdirSync(path.join(here, 'out'), { recursive: true });
      fs.appendFileSync(path.join(here, 'out/commands.log'), `\n$ ${cmd}\n${log.replace(/claimToken=\S+/g, 'claimToken=<hidden>')}`);
      done({ code: e ? (e.code ?? 1) : 0, log });
    }),
  );
const reason = (log) => log.split('\n').filter((l) => /error|✘|not |code:/i.test(l)).slice(0, 6).join(' / ').slice(0, 700);

/** What the first Durable Object reads answer after a first deploy, on v1 and v2 side by side. */
async function firstReads(sh, api, url, bootCmd) {
  const env = { NAME: names[1] };
  const builds = await Promise.all([sh('v1', 'waku build'), sh('v2', 'waku build', env)]);
  ok('both builds pass', builds.every((b) => !b.code));
  const sample = async (version, name, run) => {
    const d = await run();
    if (d.code) return ok(`${version}: deploy`, false, reason(d.log));
    const t = Date.now();
    const seen = [];
    let good = 0;
    while (good < 8 && Date.now() - t < 60_000) {
      // The direct route, and the page that Waku renders.
      const [direct, page] = await Promise.all(['/count', '/'].map((p) => fetch(url(name) + p, { headers: login }).then(async (r) => {
        const body = await r.text();
        return `${r.status} ${/count=\d+/.test(body) ? 'count' : body.slice(0, 160)}`;
      }, String)));
      const kind = `[${direct} | page ${page}]`.replace(/\s+/g, ' ');
      good = kind === '[200 count | page 200 count]' ? good + 1 : 0;
      if (seen.at(-1)?.kind !== kind) seen.push({ at: Date.now() - t, kind });
      await sleep(250);
    }
    console.log(`${version}: ${seen.map((s) => `${(s.at / 1000).toFixed(1)}s ${s.kind}`).join(' -> ')}`);
    ok(`${version}: Durable Object answers in the end`, good >= 8);
  };
  for (let round = 1; round <= 3; round++) {
    console.log(`round ${round}`);
    await sh('v1', bootCmd);
    await Promise.all([
      sample('v1', NAME, () => sh('v1', 'wrangler deploy')),
      sample('v2', names[1], () => sh('v2', 'cf deploy --prebuilt', env)),
    ]);
    await Promise.all(names.map((n) => api(`/workers/scripts/${n}?force=true`, 'DELETE')));
  }
}

async function deploy() {
  if (!args.includes('--yes')) throw new Error('This deploys Workers. Pass --yes, and see README.md.');
  const temporary = args.includes('--temporary');
  const boot = path.join(here, 'v1/out-boot');
  fs.mkdirSync(boot, { recursive: true });
  fs.writeFileSync(path.join(boot, 'boot.js'), "export default { fetch: () => new Response('boot') };");
  // The v1 app binds to itself, and Cloudflare wants the target to exist first.
  const bootCmd = `wrangler deploy out-boot/boot.js --name ${NAME} --compatibility-date 2026-12-17 --config out-boot/none.json`;
  fs.writeFileSync(path.join(boot, 'none.json'), '{}');
  if (temporary) {
    // Wrangler keeps the temporary account here, and nowhere we'd have to search for it.
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'deploy-check-'));
    if (fs.existsSync(path.join(os.homedir(), '.wrangler'))) throw new Error('~/.wrangler exists, so the login would go there.');
    process.env.XDG_CONFIG_HOME = home;
    const r = await sh('v1', `${bootCmd} --temporary`);
    if (r.code) throw new Error(`No temporary account: ${reason(r.log)}`);
    const file = path.join(home, '.wrangler/wrangler-temporary-account.toml');
    const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    fs.rmSync(home, { recursive: true, force: true });
    const value = (re) => re.exec(text ?? '')?.[1];
    process.env.CLOUDFLARE_API_TOKEN = value(/^\s*(?:apiToken|api_token|token)\s*=\s*"([^"]+)"/m) ?? '';
    process.env.CLOUDFLARE_ACCOUNT_ID = value(/^\s*(?:accountId|account_id|id)\s*=\s*"([0-9a-f]{32})"/m) ?? '';
    if (!process.env.CLOUDFLARE_API_TOKEN || !process.env.CLOUDFLARE_ACCOUNT_ID) {
      throw new Error(`Could not read the temporary account. Keys: ${(text ?? 'no file').replace(/=.*/g, '')}`);
    }
  }
  const { CLOUDFLARE_API_TOKEN: apiToken, CLOUDFLARE_ACCOUNT_ID: account } = process.env;
  if (!apiToken || !account) throw new Error('Set CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID, or pass --temporary.');
  const api = async (p, method = 'GET') => {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${p}`, { method, headers: { authorization: `Bearer ${apiToken}` } });
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
  const existing = async () => {
    const r = await api('/workers/scripts');
    if (!r.success) throw new Error(`Can't list Workers: ${JSON.stringify(r.errors)}`);
    return r.result.map((s) => s.id).filter((id) => names.includes(id));
  };
  // Never touch a Worker that this run didn't make.
  const found = await existing();
  if (found.length && !temporary) throw new Error(`Already exists, so nothing was done: ${found}`);
  const { subdomain } = (await api('/workers/subdomain')).result ?? {};
  if (!subdomain) throw new Error('The account has no workers.dev subdomain.');
  const url = (n) => `https://${n}.${subdomain}.workers.dev`;

  try {
    if (args.includes('--first-reads')) return await firstReads(sh, api, url, bootCmd);
    if (!temporary) {
      const r = await sh('v1', bootCmd);
      if (r.code) throw new Error(`Bootstrap failed: ${reason(r.log)}`);
    }
    let workflow = true;
    const builds = await Promise.all([sh('v1', 'waku build'), sh('v2', 'waku build')]);
    ok('both builds pass', builds.every((b) => !b.code), builds.map((b) => reason(b.log)).join());
    let v1 = await sh('v1', 'wrangler deploy');
    if (v1.code && temporary && /workflow/i.test(v1.log)) {
      console.log(`note Workflows are refused here: ${reason(v1.log)}`);
      workflow = false;
      const f = path.join(here, 'v1/dist/server/wrangler.json');
      const c = JSON.parse(fs.readFileSync(f, 'utf8'));
      fs.writeFileSync(f, JSON.stringify({ ...c, workflows: [] }));
      v1 = await sh('v1', 'wrangler deploy');
      await sh('v2', 'waku build', { NO_WORKFLOW: '1' });
    }
    ok('v1: wrangler deploy', !v1.code, reason(v1.log));
    const before = await check('v1', url(NAME), 'v1', { workflow });

    const v2 = await sh('v2', 'cf deploy --prebuilt');
    ok('v2 over v1: cf deploy --prebuilt', !v2.code, reason(v2.log));
    const after = await check('v2 over v1', url(NAME), 'v2', { workflow });
    // `check` reads the count twice, then loads the page twice more: page, logged in.
    ok(`v2 over v1: Durable Object data survives (${before} then ${after})`, before > 0 && after > before);

    const env = { NAME: names[1], ...(!workflow && { NO_WORKFLOW: '1' }) };
    await sh('v2', 'waku build', env);
    const fresh = await sh('v2', 'cf deploy --prebuilt', env);
    ok('v2 on a new name, without a bootstrap Worker', !fresh.code, reason(fresh.log));
    if (!fresh.code) await check('v2 on a new name', url(names[1]), 'v2', { workflow });
  } finally {
    for (const n of names) {
      const s = await api(`/workers/scripts/${n}?force=true`, 'DELETE');
      const w = await api(`/workflows/${n}-flow`, 'DELETE');
      console.log(`cleanup ${n}: Worker ${s.status}, Workflow ${w.status}`);
    }
    const left = await existing();
    ok('cleanup: no test Worker left', !left.length, left.join());
  }
}

if (command === 'check') await check('local', args[0], args[1]);
else if (command === 'deploy') await deploy();
else throw new Error('Use `check <url> <v1|v2>` or `deploy --yes [--temporary]`.');
console.log(failed ? `\n${failed} FAILED` : '\nall passed');
process.exit(failed ? 1 : 0);
