// When /api/snapshot fails (review 2026-12-07): a 5xx with nothing cached says so in the banner, the header badge and
// the pick instead of "OK" and "Waiting for data…" forever; a stalled request times out and reads as offline; the
// Offline banner names the day of the data it shows. Every project; console errors fail unless allowed.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const isSnapshot = (url: URL) => url.pathname === '/api/snapshot';

/** Installs the page clock at `iso`, pins the /api Date header, patches /api/snapshot; `down` fails /api as offline. */
async function snapshotAt(page: Page, iso: string, patch?: (body: { generatedAt: string }) => void) {
  const ms = Date.parse(iso);
  await page.clock.install({ time: ms });
  const state = { down: false };
  await page.route('**/api/**', async (route) => {
    if (state.down) return route.abort('internetdisconnected');
    const res = await route.fetch();
    const headers: Record<string, string> = { ...res.headers(), date: new Date(ms).toUTCString() };
    if (!patch || !isSnapshot(new URL(route.request().url()))) return route.fulfill({ response: res, headers });
    const body = await res.json();
    patch(body);
    delete headers['content-length'];
    delete headers['content-encoding'];
    delete headers.etag;
    await route.fulfill({ response: res, headers, body: JSON.stringify(body) });
  });
  return state;
}

test('a 5xx on the first load says the data cannot be reached, not OK and "Waiting for data…"', async ({
  page,
  allowErrors,
}) => {
  allowErrors.push(/status of 503/);
  await page.route(isSnapshot, (route) => route.fulfill({ status: 503, body: 'down' }));
  await page.goto('/');
  await expect(page.locator('.app-banner[role="status"]')).toHaveText("Can't reach the data (HTTP 503) – retrying");
  await expect(page.locator('#pick-title')).toHaveText('Data unavailable – retrying');
  await expect(page.getByTestId('global-fresh').locator('.fresh')).toHaveAttribute('data-badge', 'red');
});

test('a stalled snapshot request times out as offline and the next focus retries', async ({ page }) => {
  await page.clock.install();
  let requests = 0;
  await page.route(isSnapshot, () => {
    requests += 1; // never answered
  });
  await page.goto('/');
  await expect.poll(() => requests).toBe(1);
  await page.clock.runFor(16_000);
  await expect(page.locator('.app-banner')).toHaveText(/^Offline –/);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect.poll(() => requests).toBe(2);
});

test('the Offline banner names the day of the data it shows', async ({ page, allowErrors }) => {
  allowErrors.push(/ERR_INTERNET_DISCONNECTED/); // the browser logs the aborted requests
  const state = await snapshotAt(page, '2027-01-05T14:45:00Z', (body) => {
    body.generatedAt = '2027-01-05T06:30:00Z'; // 11:30 PM the night before, read at 7:45 AM MST
  });
  await page.goto('/');
  await expect(page.getByTestId('pick')).toBeVisible();
  state.down = true;
  await page.clock.runFor(11_000);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.locator('.app-banner')).toHaveText('Offline – showing data from 11:30 PM yesterday');
});
