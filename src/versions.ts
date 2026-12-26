import fs from 'node:fs';
import { findPackageJSON } from 'node:module';
import path from 'node:path';

function installedVersion(name: string, root: string): string {
  try {
    // Not every package exports its package.json, so `require` can't read it.
    const file = findPackageJSON(name, path.join(root, 'package.json'));
    if (file) return JSON.parse(fs.readFileSync(file, 'utf8')).version;
  } catch {
    // Not installed.
  }
  return 'not found';
}

/** An error of this library, with the versions that the app at `root` uses. */
export function errorWithVersions(message: string, root: string, viteVersion: string) {
  const versions = ['waku', '@cloudflare/vite-plugin'].map(
    (name) => `${name} ${installedVersion(name, root)}`,
  );
  return new Error(
    `[waku-cloudflare] ${message}\nVersions found: ${versions.join(', ')}, vite ${viteVersion}.`,
  );
}
