// Installs `package.tgz` in the test apps, in place of the linked library. Run it in the repo's
// root, after `pnpm pack --out package.tgz`. It changes pnpm-workspace.yaml and the lockfile.
import { execFileSync } from 'node:child_process';

const pnpm = (...args: string[]) => execFileSync('pnpm', args, { stdio: 'inherit' });

const overrides = JSON.stringify({ 'waku-cloudflare': 'file:package.tgz' });
pnpm('config', 'set', '--location=project', '--json', 'overrides', overrides);
// Everything that the override and the version set leave alone stays pinned.
pnpm('install', '--no-frozen-lockfile');
