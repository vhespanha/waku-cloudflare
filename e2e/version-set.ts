// Switches every test app to a version set: `pnpm version-set <name>`, then `pnpm install`.
// It only changes the `catalog` in pnpm-workspace.yaml. `git checkout` restores the pinned set.
import { execFileSync } from 'node:child_process';

/** What each set changes in the catalog. The other entries keep their pinned version. */
const sets: Record<string, Record<string, string>> = {
  pinned: {},
  // The lower ends of `peerDependencies` in package.json, and the first `wrangler` with
  // `createTestHarness`. Its types go with that `wrangler`.
  oldest: {
    '@cloudflare/vite-plugin': '1.40.1',
    '@cloudflare/workers-types': '4.20260609.1',
    vite: '8.3.7',
    waku: '1.0.0-rc.6',
    wrangler: '4.99.0',
  },
};

const pnpm = (...args: string[]) => execFileSync('pnpm', args, { encoding: 'utf8' });

const name = process.argv[2] ?? '';
const set = Object.hasOwn(sets, name) ? sets[name] : undefined;
if (!set) {
  throw new Error(
    `Unknown version set "${name}". Expected one of: ${Object.keys(sets).join(', ')}.`,
  );
}

const catalog = JSON.parse(pnpm('config', 'get', 'catalog', '--json'));
for (const dependency of Object.keys(set)) {
  if (!(dependency in catalog)) throw new Error(`${dependency} is not in the catalog.`);
}
pnpm(
  'config',
  'set',
  '--location=project',
  '--json',
  'catalog',
  JSON.stringify({ ...catalog, ...set }),
);
