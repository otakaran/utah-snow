// Offline shell (public/sw.js; review 2026-12-07): after one online visit, a NEW page opened with no signal renders
// the briefing from the service worker's cache and the last snapshot, under the Offline banner. Runs only in the
// `offline` project (Chromium, service workers allowed); every other project blocks the worker.
import { expect, guardPage, test } from './fixtures.ts';

const OFFLINE_NOISE = /ERR_INTERNET_DISCONNECTED|Failed to load resource|Manifest/;

test('after one online visit, a fresh page opened offline renders the briefing from the cache', async ({
  page,
  context,
  allowErrors,
}) => {
  allowErrors.push(OFFLINE_NOISE);
  await page.goto('/');
  await expect(page.getByTestId('pick').locator('#pick-title')).not.toHaveText('Waiting for data…');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await caches.match('/')) !== undefined)).toBe(true);

  // The cached shell never points at a file the cache lacks (a redeploy drops old chunks from the server).
  const missing = await page.evaluate(async () => {
    const html = await ((await caches.match('/')) as Response).text();
    const paths = html.match(/\/(?:assets|fonts)\/[\w.@~-]+/g) ?? [];
    const out: string[] = [];
    for (const p of paths) if (!(await caches.match(p))) out.push(p);
    return { paths: paths.length, out };
  });
  expect(missing.paths).toBeGreaterThan(1);
  expect(missing.out).toEqual([]);

  // A missing chunk gets the SPA's 200 HTML from the server: it must never be stored as a script.
  await page.evaluate(() => fetch('/assets/does-not-exist-abc.js').then((r) => r.text()));
  expect(await page.evaluate(async () => (await caches.match('/assets/does-not-exist-abc.js')) === undefined)).toBe(
    true,
  );

  await context.setOffline(true);
  const fresh = await context.newPage();
  const errors: string[] = [];
  await guardPage(fresh, errors);
  const res = await fresh.goto('/');
  expect(res?.fromServiceWorker()).toBe(true);
  await expect(fresh.getByTestId('pick').locator('#pick-title')).not.toHaveText(/Waiting for data|No data/);
  await expect(fresh.locator('.app-banner')).toHaveText(/^Offline – showing data from /);
  await expect(fresh.getByTestId('forecast')).toBeVisible();
  expect(errors.filter((e) => !OFFLINE_NOISE.test(e))).toEqual([]);
  await context.setOffline(false);
});

// 2026-12-07 review: with one bar in a canyon parking lot the navigation waited on the network for good.
test('on a stalled connection a fresh page gets the cached shell after about 4 s', async ({
  page,
  context,
  allowErrors,
}) => {
  allowErrors.push(OFFLINE_NOISE);
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined));
  await expect.poll(() => page.evaluate(async () => (await caches.match('/')) !== undefined)).toBe(true);
  let stalled = 0;
  await context.route(
    (url) => url.pathname === '/',
    () => {
      stalled += 1; // the worker's network fetch of the document: never answered
    },
  );
  const fresh = await context.newPage();
  const errors: string[] = [];
  await guardPage(fresh, errors);
  const t0 = Date.now();
  const res = await fresh.goto('/', { timeout: 15_000 });
  const waited = Date.now() - t0;
  expect(stalled).toBeGreaterThan(0);
  expect(res?.fromServiceWorker()).toBe(true);
  expect(waited).toBeGreaterThan(3_500);
  expect(waited).toBeLessThan(9_000);
  await expect(fresh.getByTestId('pick').locator('#pick-title')).not.toHaveText(/Waiting for data|No data/);
  expect(errors.filter((e) => !OFFLINE_NOISE.test(e))).toEqual([]);
});
