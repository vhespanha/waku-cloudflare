// Tags the commit that a published version was built from, unless it has a tag. In a clone of the
// package's repo: `node e2e/tag-version.ts <package>` for the newest version, or `<package>@<version>`.
import { execFileSync } from 'node:child_process';

const registry = process.env.npm_config_registry ?? 'https://registry.npmjs.org';

const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8' }).trim();

type Attestations = {
  attestations: { predicateType: string; bundle: { dsseEnvelope: { payload: string } } }[];
};

/** Reads a path of the npm registry. Returns undefined when npm doesn't have it. */
async function read<T>(route: string): Promise<T | undefined> {
  const url = `${registry.replace(/\/$/, '')}/${route}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (res.status === 404) return undefined;
  if (!res.ok) throw new Error(`${url} answered ${res.status}: ${await res.text()}`);
  return (await res.json()) as T;
}

/** The commit in the provenance of a version, or undefined when it has no provenance. */
async function sourceCommit(name: string, version: string): Promise<string | undefined> {
  const answer = await read<Attestations>(`-/npm/v1/attestations/${name}@${version}`);
  const provenance = answer?.attestations.find(
    ({ predicateType }) => predicateType === 'https://slsa.dev/provenance/v1',
  );
  if (!provenance) return undefined;
  const statement = JSON.parse(
    Buffer.from(provenance.bundle.dsseEnvelope.payload, 'base64').toString(),
  );
  const commit = statement.predicate.buildDefinition.resolvedDependencies?.[0]?.digest?.gitCommit;
  if (!/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error(
      `The provenance of ${name}@${version} has no commit: ${JSON.stringify(statement)}`,
    );
  }
  return commit;
}

/** Pushes the tag, if one is needed, and returns what happened. */
async function tagVersion(name: string, versionOrTag = 'latest') {
  const published = await read<{ version: string }>(`${name}/${versionOrTag}`);
  if (!published) return `${name}@${versionOrTag} is not on npm.`;
  const { version } = published;
  const tag = `refs/tags/v${version}`;
  if (git('ls-remote', 'origin', tag)) return `${name}@${version} already has a tag.`;
  const commit = await sourceCommit(name, version);
  if (!commit) return `${name}@${version} has no provenance.`;
  git('push', 'origin', `${commit}:${tag}`);
  return `Tagged ${commit} as v${version}.`;
}

const [name, version] = (process.argv[2] ?? '').split('@');
if (!name) throw new Error('Expected the name of a package.');
console.log(await tagVersion(name, version));
