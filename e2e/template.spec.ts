import { expect, test as base, type Page } from '@playwright/test';
import { createApp, startBuiltWorker, startWakuDev, type Server } from './app.ts';

// The two groups run in parallel. The tests in a group share a server and run in order.
base.describe.configure({ mode: 'parallel' });

// Every test fails if its page logs an error.
const test = base.extend({
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(String(error)));
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text());
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});

/** Clicks the client-side counter until it reacts: clicks made before hydration are lost. */
async function waitForHydration(page: Page) {
  await expect(async () => {
    await page.getByRole('button', { name: 'Increment' }).click();
    await expect(page.getByText(/^Count: [1-9]/)).toBeVisible({ timeout: 500 });
  }).toPass({ timeout: 30_000 });
}

for (const [mode, startServer] of [
  ['built Worker', startBuiltWorker],
  ['waku dev', startWakuDev],
] as const) {
  test.describe(mode, () => {
    test.describe.configure({ mode: 'default' });

    let server: Server | undefined;

    test.beforeAll(async () => {
      server = await startServer(await createApp('template'));
    });
    test.afterAll(() => server?.close());
    test.beforeEach(async ({ page }) => {
      await page.goto(server!.url.href);
    });

    test('a client component hydrates', async ({ page }) => {
      await expect(page.getByText('Count: 0')).toBeVisible();
      await waitForHydration(page);
    });

    test('a server action changes a Durable Object', async ({ page }) => {
      await expect(page.getByText('Votes: 0')).toBeVisible();
      await waitForHydration(page);
      await page.getByRole('button', { name: 'Vote' }).click();
      await expect(page.getByText('Votes: 1')).toBeVisible();

      await page.reload();
      await expect(page.getByText('Votes: 1')).toBeVisible();
    });

    test('Tailwind styles the page', async ({ page }) => {
      const button = page.getByRole('button', { name: 'Increment' });
      await expect(button).toHaveCSS('background-color', 'rgb(0, 0, 0)');
      await expect(button).toHaveCSS('padding-left', '8px');
    });
  });
}
