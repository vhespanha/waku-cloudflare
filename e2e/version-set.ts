// Switches every test app to a version set: `pnpm version-set <name>`, then `pnpm install`.
// It only changes the `catalog` in pnpm-workspace.yaml. `git checkout` restores the pinned set.
import { execFileSync } from 'node:child_process';

/**
 * What each set changes in the catalog: a version, or a tag that is looked up on npm.
 * The other entries keep their pinned version.
 */
const sets: Record<string, Record<string, string>> = {
  pinned: {},
  // The lower ends of `peerDependencies` in package.json, and the lowest `wrangler` that this
  // Cloudflare plugin accepts. The types go with that `wrangler`.
  oldest: {
    '@cloudflare/vite-plugin': '1.65.0',
    '@cloudflare/workers-types': '5.20261019.1',
    vite: '8.3.7',
    waku: '1.0.0-rc.6',
    wrangler: '4.152.0',
  },
  newest: {
    // `latest` is version 2.
    '@cloudflare/vite-plugin': 'latest-1',
    '@cloudflare/workers-types': 'latest',
    vite: 'latest',
    waku: 'latest',
    wrangler: 'latest',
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
for (const [dependency, versionOrTag] of Object.entries(set)) {
  if (!(dependency in catalog)) throw new Error(`${dependency} is not in the catalog.`);
  // Writes the version, not the tag: for a tag, pnpm skips versions published in the last day.
  catalog[dependency] = pnpm('view', `${dependency}@${versionOrTag}`, 'version').trim();
  console.log(`${dependency} ${catalog[dependency]}`);
}
pnpm('config', 'set', '--location=project', '--json', 'catalog', JSON.stringify(catalog));
