import { spawn } from 'node:child_process';
import { once } from 'node:events';

type Options = {
  cwd: string;
  env?: Record<string, string>;
  /** Milliseconds after which the process is killed. */
  timeout?: number;
};

/** Starts a Node process and collects what it prints. */
export function start(args: string[], { cwd, env, timeout }: Options) {
  const { FORCE_COLOR: _, ...inherited } = process.env;
  const child = spawn(process.execPath, args, {
    cwd,
    env: { ...inherited, CI: '1', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false', ...env },
    timeout,
  });
  const result = { child, output: '' };
  child.stdout.on('data', (chunk) => (result.output += chunk));
  child.stderr.on('data', (chunk) => (result.output += chunk));
  return result;
}

/** Runs a Node process until it exits. */
export async function run(args: string[], options: Options) {
  const command = start(args, options);
  const [exitCode] = await once(command.child, 'close');
  return { exitCode: exitCode as number | null, output: command.output };
}
