import { spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs/promises';
import { connect, createServer } from 'node:net';
import path from 'node:path';
import { createTestHarness } from 'wrangler';

const root = path.resolve(import.meta.dirname, '..');
const generated = ['dist', '.wrangler', '.vite'];

export type Server = {
  url: URL;
  fetch(
    url: string,
    init?: { headers?: Record<string, string> },
  ): Promise<{ status: number; text(): Promise<string> }>;
  close(): Promise<void>;
};

/**
 * Copies a test app, so that every test builds and stores data in its own directory.
 * `replace` maps a file of the app to the variant that takes its place.
 */
export async function createApp(name: string, replace: Record<string, string> = {}) {
  await fs.mkdir(path.join(root, 'test-results'), { recursive: true });
  const dir = await fs.mkdtemp(path.join(root, 'test-results', `${name}-`));
  await fs.cp(path.join(import.meta.dirname, 'fixtures', name), dir, {
    recursive: true,
    filter: (source) => !generated.includes(path.basename(source)),
  });
  // Makes the copy the root of its own repository, as in a real app. Otherwise Tailwind sees that
  // `test-results` is ignored by git, and scans all of `node_modules`.
  await fs.mkdir(path.join(dir, '.git'));
  for (const [file, variant] of Object.entries(replace)) {
    await fs.copyFile(path.join(dir, variant), path.join(dir, file));
  }
  return dir;
}

function start(dir: string, bin: string, args: string[]) {
  const { FORCE_COLOR: _, ...env } = process.env;
  const child = spawn(process.execPath, [path.join('node_modules', bin), ...args], {
    cwd: dir,
    env: { ...env, CI: '1', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false' },
  });
  const result = { child, output: '' };
  child.stdout.on('data', (chunk) => (result.output += chunk));
  child.stderr.on('data', (chunk) => (result.output += chunk));
  return result;
}

async function run(dir: string, bin: string, args: string[]) {
  const command = start(dir, bin, args);
  const [exitCode] = await once(command.child, 'close');
  return { exitCode: exitCode as number | null, output: command.output };
}

export const wakuBuild = (dir: string) => run(dir, 'waku/cli.js', ['build']);

/** Runs `waku dev` for a setup that must stop it. If it starts anyway, this kills it. */
export async function wakuDevExit(dir: string) {
  const dev = start(dir, 'waku/cli.js', ['dev', '--port', String(await freePort())]);
  const timer = setTimeout(() => dev.child.kill(), 30_000);
  const [exitCode] = await once(dev.child, 'close');
  clearTimeout(timer);
  return { exitCode: exitCode as number | null, output: dev.output };
}

/** Replaces the Cloudflare plugin of an app with version 2. */
export async function installPluginV2(dir: string) {
  const modules = path.join(dir, 'node_modules');
  const plugin = path.join(modules, '@cloudflare/vite-plugin');
  await fs.rm(plugin, { recursive: true });
  await fs.symlink(await fs.realpath(path.join(modules, 'cloudflare-vite-plugin-v2')), plugin);
}

export const wrangler = (dir: string, ...args: string[]) =>
  run(dir, 'wrangler/bin/wrangler.js', args);

/** Builds the app and runs the built Worker. */
export async function startBuiltWorker(dir: string): Promise<Server> {
  const { exitCode, output } = await wakuBuild(dir);
  if (exitCode !== 0) throw new Error(`waku build failed:\n${output}`);
  return serveBuild(dir);
}

const wranglerJson = (dir: string) => path.join(dir, 'dist/server/wrangler.json');

/** Reads the module that the built Worker starts from. */
export async function builtMain(dir: string): Promise<string> {
  return JSON.parse(await fs.readFile(wranglerJson(dir), 'utf8')).main;
}

/** Runs a Worker that is already built, starting from `main` if given. */
export async function serveBuild(dir: string, main?: string): Promise<Server> {
  if (main) {
    const config = JSON.parse(await fs.readFile(wranglerJson(dir), 'utf8'));
    await fs.writeFile(wranglerJson(dir), JSON.stringify({ ...config, main }));
  }
  const harness = createTestHarness({
    workers: [{ configPath: wranglerJson(dir) }],
  });
  const { url } = await harness.listen();
  return { url, fetch: harness.fetch, close: () => harness.close() };
}

/** Runs the app with `waku dev`. */
export async function startWakuDev(dir: string): Promise<Server> {
  const port = await freePort();
  const dev = start(dir, 'waku/cli.js', ['dev', '--port', String(port)]);
  const closed = once(dev.child, 'close');
  const url = new URL(`http://localhost:${port}`);
  const server: Server = {
    url,
    fetch: (route, init) => fetch(new URL(route, url), init),
    async close() {
      dev.child.kill();
      await closed;
    },
  };
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline && dev.child.exitCode === null) {
    if (await isListening(port)) return server;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  await server.close();
  throw new Error(`waku dev did not start:\n${dev.output}`);
}

async function isListening(port: number) {
  const socket = connect(port, 'localhost');
  try {
    await once(socket, 'connect');
    return true;
  } catch {
    return false;
  } finally {
    socket.destroy();
  }
}

/**
 * Finds a free port below the ones the system gives out by itself. Otherwise a server of
 * another test could take the port before `waku dev` does, and answer in its place.
 */
async function freePort(): Promise<number> {
  const port = randomInt(20_000, 32_000);
  const server = createServer().listen(port);
  try {
    await once(server, 'listening');
  } catch {
    return freePort();
  }
  server.close();
  await once(server, 'close');
  return port;
}

/** Whether the app uses at least this version of the Cloudflare plugin. */
export async function hasPluginSince(dir: string, major: number, minor: number) {
  const file = path.join(dir, 'node_modules/@cloudflare/vite-plugin/package.json');
  const { version } = JSON.parse(await fs.readFile(file, 'utf8')) as { version: string };
  const [installedMajor = 0, installedMinor = 0] = version.split('.').map(Number);
  return installedMajor > major || (installedMajor === major && installedMinor >= minor);
}
