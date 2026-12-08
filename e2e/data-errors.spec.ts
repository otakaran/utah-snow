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
  let down = true;
  await page.route(isSnapshot, (route) => (down ? route.fulfill({ status: 503, body: 'down' }) : route.fallback()));
  await page.goto('/');
  await expect(page.locator('.app-banner[role="status"]')).toHaveText("Can't reach the data (HTTP 503) – retrying");
  await expect(page.locator('#pick-title')).toHaveText('No data');
  await expect(page.getByTestId('global-fresh').locator('.fresh')).toHaveAttribute('data-badge', 'red');
  // Wave-1 review: recovery waited for the 2-minute poll. The first load retries after 5 s, 15 s and 30 s.
  down = false;
  await expect(page.locator('#pick-title')).not.toHaveText('No data', { timeout: 8_000 });
});

test('a stalled snapshot request times out as offline and the next focus retries', async ({ page }) => {
  await page.clock.install();
  let requests = 0;
  await page.route(isSnapshot, () => {
    requests += 1; // never answered
  });
  await page.goto('/');
  await expect.poll(() => requests).toBe(1);
  const fresh = page.getByTestId('global-fresh').locator('.fresh');
  await expect(fresh).toHaveAttribute('data-badge', 'grey'); // no data yet is never "OK", whatever health says
  await page.clock.runFor(16_000);
  await expect(page.locator('.app-banner')).toHaveText(/^Offline –/);
  await expect(fresh).toHaveAttribute('data-badge', 'amber'); // the badge agrees with the banner
  await expect(fresh).toContainText('Offline');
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

// 2026-12-07 review: with signal back, the banner stayed up to the next 2-min tick (cams: the next minute).
test('when the connection returns, the snapshot and cam states refresh at once', async ({ page, allowErrors }) => {
  allowErrors.push(/ERR_INTERNET_DISCONNECTED/);
  const state = await snapshotAt(page, '2027-01-05T14:45:00Z');
  const asked = { snapshot: 0, cams: 0 };
  page.on('request', (req) => {
    const path = new URL(req.url()).pathname;
    if (path === '/api/snapshot') asked.snapshot += 1;
    if (path === '/api/cams') asked.cams += 1;
  });
  await page.goto('/');
  await expect.poll(() => asked.cams).toBe(1); // the stake row starts the cam poll
  state.down = true;
  await page.clock.runFor(11_000);
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await expect(page.locator('.app-banner')).toHaveText(/^Offline –/);
  const before = { ...asked };
  state.down = false;
  await page.evaluate(() => dispatchEvent(new Event('online'))); // no clock time passes
  await expect(page.locator('.app-banner')).toHaveCount(0);
  expect(asked.snapshot).toBe(before.snapshot + 1);
  await expect.poll(() => asked.cams).toBe(before.cams + 1);
});

// Live check 2026-12-08: going offline showed only at the next failed poll (up to 2 min).
test('losing the connection shows Offline at once', async ({ page }) => {
  await snapshotAt(page, '2027-01-05T14:45:00Z');
  await page.goto('/');
  await expect(page.getByTestId('pick')).toBeVisible();
  await page.evaluate(() => dispatchEvent(new Event('offline'))); // no clock time passes, no poll runs
  await expect(page.locator('.app-banner')).toHaveText(/^Offline –/);
  await expect(page.getByTestId('global-fresh').locator('.fresh')).toContainText('Offline');
});
