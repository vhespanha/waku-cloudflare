import fs from 'node:fs';
const c = JSON.parse(fs.readFileSync('dist/server/wrangler.json'));
const ok = 'name compatibility_date compatibility_flags vars durable_objects migrations kv_namespaces r2_buckets triggers queues workflows d1_databases'.split(' ');
const o = {}; for (const k of ok) { const v = c[k]; const empty = v == null || (Array.isArray(v) ? !v.length : typeof v === "object" && Object.values(v).every((x) => Array.isArray(x) && !x.length)); if (!empty) o[k] = v; }
Object.assign(o, { main: '../server/worker.js', no_bundle: true, assets: { ...c.assets, directory: '../public' } });
fs.mkdirSync('dist/workerd', { recursive: true }); fs.writeFileSync('dist/workerd/wrangler.json', JSON.stringify(o, null, 1)); console.log(Object.keys(o).join(' '));
