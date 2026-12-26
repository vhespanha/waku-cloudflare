// Tests the packed library on a version set, as CI does: `pnpm test:packed <set>`.
// It works in a temporary copy, because a version set changes tracked files. The copy includes
// uncommitted changes.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const set = process.argv[2];
if (!set) throw new Error('Expected the name of a version set. They are in e2e/version-set.ts.');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'waku-cloudflare-packed-'));
const run = (file: string, ...args: string[]) =>
  execFileSync(file, args, {
    cwd: dir,
    stdio: 'inherit',
    env: { ...process.env, PACKED_FILE: 'package.tgz' },
  });

const files = execFileSync(
  'git',
  ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
  {
    cwd: root,
    encoding: 'utf8',
  },
);
for (const file of files.split('\0')) {
  // A deleted file stays in the list until the deletion is staged.
  if (!file || !fs.existsSync(path.join(root, file))) continue;
  fs.cpSync(path.join(root, file), path.join(dir, file));
}

try {
  run('git', 'init', '--quiet');
  run('pnpm', 'install', '--frozen-lockfile');
  run('pnpm', 'pack', '--out', 'package.tgz');
  run('pnpm', 'version-set', set);
  run('node', 'e2e/install-packed.ts');
  run('pnpm', 'test');
} catch {
  console.error(`Failed on the version set "${set}". The copy is still in ${dir}`);
  process.exit(1);
}
fs.rmSync(dir, { recursive: true });
