// Waits until Workers Builds has deployed and checked the test Worker for a commit, and fails if
// it didn't: `node e2e/wait-for-deploy.ts <commit> [minutes]`. See docs/test-worker.md.
import { setTimeout as sleep } from 'node:timers/promises';

const checkName = 'Workers Builds: worker-entry';
// Any app can use that name, so the check also has to come from Cloudflare's app.
const appId = 85455;

const { GITHUB_API_URL = 'https://api.github.com', GITHUB_REPOSITORY, GH_TOKEN } = process.env;

/** An error that waiting longer can't fix. */
class DeployFailed extends Error {}

type CheckRun = { status: string; conclusion: string | null; details_url: string };

/** The newest check of the deploy, or undefined when the commit has none. */
async function readCheck(commit: string): Promise<CheckRun | undefined> {
  const url = new URL(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/commits/${commit}/check-runs`);
  url.search = String(new URLSearchParams({ check_name: checkName, app_id: String(appId) }));
  const res = await fetch(url, {
    headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GH_TOKEN}` },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    const answer = `${url.href} answered ${res.status}: ${await res.text()}`;
    // Waiting doesn't fix a wrong token, repo or commit.
    throw [401, 404, 422].includes(res.status) ? new DeployFailed(answer) : new Error(answer);
  }
  const { check_runs: runs } = (await res.json()) as { check_runs: (CheckRun & { id: number })[] };
  // A retried build can add a second check.
  return runs.toSorted((a, b) => b.id - a.id)[0];
}

async function waitForDeploy(commit: string, minutes: number) {
  const timeout = minutes * 60_000;
  const deadline = Date.now() + timeout;
  for (;;) {
    let state: string;
    try {
      const check = await readCheck(commit);
      if (check?.status === 'completed') {
        const result = `"${checkName}" ended with "${check.conclusion}": ${check.details_url}`;
        if (check.conclusion !== 'success') throw new DeployFailed(result);
        return result;
      }
      state = check ? `the check is "${check.status}"` : 'the commit has no such check';
    } catch (error) {
      if (error instanceof DeployFailed) throw error;
      // GitHub can be down for a moment.
      state = String(error);
    }
    if (Date.now() >= deadline) {
      throw new DeployFailed(
        `"${checkName}" didn't succeed on ${commit} within ${minutes} minutes: ${state}.`,
      );
    }
    console.log(`Waiting: ${state}.`);
    // Every 10 seconds, with the default of 30 minutes.
    await sleep(timeout / 180);
  }
}

const [commit, minutes = '30'] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('Expected the full hash of a commit.');
if (!(Number(minutes) > 0)) throw new Error('Expected a number of minutes.');
if (!GITHUB_REPOSITORY || !GH_TOKEN) throw new Error('Set GITHUB_REPOSITORY and GH_TOKEN.');
console.log(await waitForDeploy(commit!, Number(minutes)));
