import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { unpack, type TarballFile } from '@publint/pack';
import { publint } from 'publint';
import { formatMessage } from 'publint/utils';

const root = path.resolve(import.meta.dirname, '..');
const fixtures = path.join(import.meta.dirname, 'fixtures');

// CI sets this to the file it packed and installed in the test apps.
const packedFile = process.env.PACKED_FILE;

let rootDir: string;
let files: TarballFile[];

test.beforeAll(async () => {
  const file = packedFile ? path.resolve(root, packedFile) : test.info().outputPath('package.tgz');
  if (!packedFile) {
    // `pnpm test` has already built `dist`, and the other tests are reading it.
    execFileSync('pnpm', ['pack', '--ignore-scripts', '--out', file], { cwd: root });
  }
  ({ rootDir, files } = await unpack(await fs.readFile(file)));
});

test('publint accepts the packed file', async () => {
  const { messages, pkg } = await publint({ pkgDir: rootDir, pack: { files } });
  expect(messages.map((message) => formatMessage(message, pkg, { color: false }))).toEqual([]);
});

test('no built file imports the Cloudflare plugin', () => {
  const built = files.filter(({ name }) => name.startsWith(`${rootDir}/dist/`));
  expect(built.map(({ name }) => path.basename(name))).toContain('index.d.ts');

  const imports =
    /(?:\b(?:from|import|require|module)\b\s*\(?\s*|\btypes\s*=\s*)(['"`])@cloudflare\/vite-plugin(?:\/.*?)?\1/;
  const importing = built.filter(({ data }) => imports.test(new TextDecoder().decode(data)));
  expect(importing.map(({ name }) => name)).toEqual([]);
});

test('every test app has the packed file installed', async () => {
  test.skip(!packedFile, 'Without PACKED_FILE, the apps use the linked library.');
  for (const app of await fs.readdir(fixtures)) {
    const installed = await fs.realpath(path.join(fixtures, app, 'node_modules/waku-cloudflare'));
    expect(installed, app).not.toBe(root);
    for (const { name, data } of files) {
      const copy = await fs.readFile(path.join(installed, path.relative(rootDir, name)));
      expect(copy.equals(data), `${app}: ${name}`).toBe(true);
    }
  }
});
