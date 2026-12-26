// Tells the release workflow whether the version in package.json still has to be released:
// it has an entry in CHANGELOG.md and isn't on npm. Run it in the repo's root.
import fs from 'node:fs';

const registry = process.env.npm_config_registry ?? 'https://registry.npmjs.org';

async function needsRelease(name: string, version: string) {
  const changelog = fs.readFileSync('CHANGELOG.md', 'utf8').split('\n');
  if (!changelog.includes(`## ${version}`)) {
    return { release: false, reason: `CHANGELOG.md has no entry for ${version}` };
  }
  const url = `${registry.replace(/\/$/, '')}/${name}/${version}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (res.ok) return { release: false, reason: `${name}@${version} is already on npm` };
  // Any other answer doesn't say whether npm has the version.
  if (res.status !== 404) throw new Error(`${url} answered ${res.status}: ${await res.text()}`);
  return { release: true, reason: `${name}@${version} is not on npm yet` };
}

const { name, version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const { release, reason } = await needsRelease(name, version);
console.log(`${release ? 'Release' : 'No release'}: ${reason}.`);
if (process.env.GITHUB_OUTPUT) {
  fs.appendFileSync(process.env.GITHUB_OUTPUT, `release=${release}\n`);
}
