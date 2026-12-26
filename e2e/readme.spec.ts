import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { createApp, hasSince, wakuBuild, wrangler } from './app.ts';
import { run } from './run.ts';

const root = path.resolve(import.meta.dirname, '..');

/** The files that a section of the README shows. Each code block starts with its file's path. */
function filesIn(readme: string, section: string): Record<string, string> {
  const text = readme.split(/^## /m).find((part) => part.startsWith(`${section}\n`));
  if (!text) throw new Error(`The README has no section "${section}".`);
  const blocks = text.matchAll(/^```\w+\n(\/\/ (\S+)\n[\s\S]*?)^```$/gm);
  return Object.fromEntries(Array.from(blocks, ([, code = '', file = '']) => [file, code]));
}

// What an app that follows Waku's Cloudflare guide already has. Everything else has to come from
// the README, so don't add a file here to make the test pass.
const guide = ['node_modules', 'package.json', 'src/waku.server.tsx', 'src/pages/_root.tsx'];
const guideSettings = `
  "name": "readme-app",
  "compatibility_date": "2026-06-09",
  "compatibility_flags": ["nodejs_als"],
  "assets": {
    "binding": "ASSETS",
    "directory": "./dist/public",
    "html_handling": "drop-trailing-slash"
  },`;
const homePage = `export default async function HomePage() {
  return <p>home</p>;
}
export const getConfig = async () => ({ render: 'static' }) as const;
`;

test("the README's app passes its type check, its build and the README's test", async () => {
  const readme = await fs.readFile(path.join(root, 'README.md'), 'utf8');
  const files = { ...filesIn(readme, 'Usage'), ...filesIn(readme, 'Testing') };
  expect(Object.keys(files).toSorted()).toEqual([
    'src/counter.ts',
    'src/worker.ts',
    'test/worker.test.mjs',
    'waku.config.ts',
    'wrangler.jsonc',
  ]);
  const otherSettings = '// ...your other settings';
  expect(files['wrangler.jsonc']).toContain(otherSettings);
  files['wrangler.jsonc'] = files['wrangler.jsonc']!.replace(otherSettings, guideSettings);
  files['src/pages/index.tsx'] = homePage;

  const fixture = await createApp('worker-entry');
  const tsconfig = JSON.parse(await fs.readFile(path.join(fixture, 'tsconfig.json'), 'utf8'));
  // `wrangler types` also generates the types of the runtime.
  tsconfig.compilerOptions.types = ['vite/client'];
  tsconfig.include = ['src', 'waku.config.ts', 'worker-configuration.d.ts'];
  files['tsconfig.json'] = JSON.stringify(tsconfig);

  const dir = `${fixture}-readme`;
  await fs.mkdir(path.join(dir, '.git'), { recursive: true });
  for (const file of guide) {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await fs.rename(path.join(fixture, file), path.join(dir, file));
  }
  for (const [file, content] of Object.entries(files)) {
    await fs.mkdir(path.dirname(path.join(dir, file)), { recursive: true });
    await fs.writeFile(path.join(dir, file), content);
  }

  const types = await wrangler(dir, 'types');
  expect(types.exitCode, types.output).toBe(0);
  const typecheck = await run(['node_modules/typescript/bin/tsc'], { cwd: dir });
  expect(typecheck.exitCode, typecheck.output).toBe(0);
  const build = await wakuBuild(dir);
  expect(build.exitCode, build.output).toBe(0);
  // The README says that the example needs this version. The oldest set has an older one.
  if (!(await hasSince(dir, 'wrangler', 4, 104))) return;
  const example = await run(['--test'], { cwd: dir });
  expect(example.exitCode, example.output).toBe(0);
  expect(example.output).toMatch(/pass 3\b/);
});
