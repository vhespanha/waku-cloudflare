import { once } from 'node:events';
import fs from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { run } from './run.ts';

// The scripts of .github/workflows/release.yml, against local servers in place of npm and GitHub.

type Answer = { status?: number; body?: unknown };

/** Runs a script against a server that gives these answers in turn, and repeats the last one. */
async function runWith(
  script: string,
  args: string[],
  answers: Answer[],
  env: (url: string) => Record<string, string>,
) {
  const requests: string[] = [];
  const server = createServer((req, res) => {
    const { status = 200, body = {} } = answers[Math.min(requests.length, answers.length - 1)]!;
    requests.push(req.url!);
    res.writeHead(status);
    res.end(JSON.stringify(body));
  }).listen(0);
  await once(server, 'listening');
  try {
    const { port } = server.address() as AddressInfo;
    const cwd = test.info().outputPath();
    const file = path.join(import.meta.dirname, script);
    const result = await run([file, ...args], { cwd, env: env(`http://localhost:${port}`) });
    return { ...result, requests };
  } finally {
    server.close();
  }
}

test.describe('needs-release', () => {
  const changelog = '# waku-cloudflare\n\n## 0.1.0\n\n### Minor Changes\n\n- Something\n';

  async function needsRelease(answer: Answer, content = changelog) {
    const output = test.info().outputPath('github-output');
    await fs.writeFile(
      test.info().outputPath('package.json'),
      JSON.stringify({ name: 'waku-cloudflare', version: '0.1.0' }),
    );
    await fs.writeFile(test.info().outputPath('CHANGELOG.md'), content);
    await fs.writeFile(output, '');
    const result = await runWith('needs-release.ts', [], [answer], (url) => ({
      npm_config_registry: `${url}/`,
      GITHUB_OUTPUT: output,
    }));
    return { ...result, githubOutput: await fs.readFile(output, 'utf8') };
  }

  test("releases a version that isn't on npm", async () => {
    const { exitCode, output, githubOutput, requests } = await needsRelease({ status: 404 });
    expect(exitCode, output).toBe(0);
    expect(githubOutput).toBe('release=true\n');
    expect(requests).toEqual(['/waku-cloudflare/0.1.0']);
  });

  test('skips a version that is on npm', async () => {
    const { exitCode, output, githubOutput } = await needsRelease({});
    expect(exitCode, output).toBe(0);
    expect(output).toContain('already on npm');
    expect(githubOutput).toBe('release=false\n');
  });

  test('skips a version without a changelog entry', async () => {
    const older = changelog.replace('0.1.0', '0.1.0-other');
    const { exitCode, output, githubOutput } = await needsRelease({ status: 404 }, older);
    expect(exitCode, output).toBe(0);
    expect(output).toContain('no entry for 0.1.0');
    expect(githubOutput).toBe('release=false\n');
  });

  test('fails when npm is down', async () => {
    const { exitCode, output, githubOutput } = await needsRelease({ status: 503 });
    expect(exitCode, output).toBe(1);
    expect(output).toContain('answered 503');
    expect(githubOutput).toBe('');
  });
});

test.describe('wait-for-deploy', () => {
  const commit = '3a57a741bfb9f7c3bca69b63e170fc28e9432e69';

  const checks = (...states: [status: string, conclusion: string | null][]): Answer => ({
    body: {
      check_runs: states.map(([status, conclusion], id) => ({
        id,
        status,
        conclusion,
        details_url: 'https://example.com/build',
      })),
    },
  });
  const none = checks();
  const running = checks(['in_progress', null]);
  const passed = checks(['completed', 'success']);

  // 0.3 minutes are 180 tries, one every 0.1 seconds.
  const waitForDeploy = (answers: Answer[], minutes = '0.3') =>
    runWith('wait-for-deploy.ts', [commit, minutes], answers, (url) => ({
      GITHUB_API_URL: url,
      GITHUB_REPOSITORY: 'vhespanha/waku-cloudflare',
      GH_TOKEN: 'test',
    }));

  test('waits for the check, also when GitHub is down for a moment', async () => {
    const answers = [none, { status: 503 }, running, passed];
    const { exitCode, output, requests } = await waitForDeploy(answers);
    expect(exitCode, output).toBe(0);
    expect(output).toContain('ended with "success"');
    expect(requests).toHaveLength(4);
    const url = new URL(requests[0]!, 'http://localhost');
    expect(url.pathname).toBe(`/repos/vhespanha/waku-cloudflare/commits/${commit}/check-runs`);
    expect(Object.fromEntries(url.searchParams)).toEqual({
      check_name: 'Workers Builds: worker-entry',
      app_id: '85455',
    });
  });

  for (const conclusion of ['failure', 'cancelled', 'skipped', 'neutral']) {
    test(`fails when the check ends with "${conclusion}"`, async () => {
      const { exitCode, output } = await waitForDeploy([checks(['completed', conclusion])]);
      expect(exitCode, output).toBe(1);
      expect(output).toContain(`ended with "${conclusion}": https://example.com/build`);
    });
  }

  test('uses the newest check after a retry', async () => {
    const retried = checks(['completed', 'failure'], ['completed', 'success']);
    const { exitCode, output } = await waitForDeploy([retried]);
    expect(exitCode, output).toBe(0);
  });

  for (const [state, answer, message] of [
    ['is missing', none, 'the commit has no such check'],
    ["doesn't finish", running, 'the check is "in_progress"'],
  ] as const) {
    test(`fails when the check ${state}`, async () => {
      const { exitCode, output } = await waitForDeploy([answer], '0.02');
      expect(exitCode, output).toBe(1);
      expect(output).toContain('within 0.02 minutes');
      expect(output).toContain(message);
    });
  }

  test('fails at once when GitHub refuses the token', async () => {
    const { exitCode, output, requests } = await waitForDeploy([{ status: 401 }]);
    expect(exitCode, output).toBe(1);
    expect(requests).toHaveLength(1);
  });
});
