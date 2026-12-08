// TV wall (spec §8.4, §8.10) at 1920x1080 in every project (narrower screens get the launcher). Every test also
// fails on any console error (fixtures.ts). wall-at.ts installs the page clock (not fixed) so rotation can be
// fast-forwarded, and pins every /api Date header to the same instant. Cell contents: wall-cells.spec.ts.
import type { Page } from '@playwright/test';
import { RESORT_IDS } from '../config/resorts.ts';
import { expect, test } from './fixtures.ts';
import { camsOf, DAY, NIGHT, patchCams, wallAt } from './wall-at.ts';
import { OM_BODY, stormSnapshot } from './weather-fixture.ts';

test.use({ viewport: { width: 1920, height: 1080 } });

const DAWN = '2027-01-05T13:30:00Z'; // 06:30 MST: 05:30 in the tz project's Los Angeles browser (spec §8.10)
const SAFE_BOTTOM = 1080 - 24; // --wall-safe

/** Visible elements under `testId` whose box ends below the --wall-safe margin (clipped content included). */
const belowSafe = (page: Page, testId: string) =>
  page.getByTestId(testId).evaluate((root, max) => {
    const out: string[] = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const r = el.getBoundingClientRect();
      if (el.closest('.sr-only') || r.height === 0) continue;
      if (r.bottom > max + 0.5) out.push(`${el.tagName.toLowerCase()}.${el.getAttribute('class')} ${r.bottom}`);
    }
    return out;
  }, SAFE_BOTTOM);

test('by day: 9 tiles without the app shell, cells 1-5 page after 20 s with a turn bar', async ({ page }) => {
  await wallAt(page, DAY);
  await page.goto('/#/wall?rotate=20&yt=180&set=all&hls=2&wx=0');
  const wall = page.getByTestId('wall');
  await expect(wall).toHaveAttribute('data-night', 'false');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  await expect(page.getByTestId('header-clock')).toHaveCount(0);
  await expect(page.getByTestId('footer')).toHaveCount(0);
  await expect(page.getByTestId('wall-clock')).toContainText('12:');
  await expect(page.getByTestId('pick-compact')).toBeVisible();

  const before = await camsOf(page, 'rotating');
  expect(before).toHaveLength(5);
  await expect(page.locator('[data-slot="rotating"] [data-testid="wall-turn"]')).toHaveCount(5);
  await page.clock.fastForward(20_000);
  await expect.poll(() => camsOf(page, 'rotating')).not.toEqual(before);
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
});

test('the strip under the grid shows 7 days for every resort', async ({ page }) => {
  await wallAt(page, DAY);
  await page.goto('/#/wall?wx=0');
  const cols = page.getByTestId('wall-week-col');
  await expect(cols).toHaveCount(6);
  const days = page.locator('[data-testid="wall-week-col"] [data-date]');
  await expect(days).toHaveCount(42);
  await expect(days.first()).toHaveText('T'); // Tuesday
  await expect(days.first()).toHaveAttribute('data-date', '2027-01-05');
  await expect(cols.first()).toContainText('—'); // the seed's '{}' NWS payloads
  expect(await belowSafe(page, 'wall-snow')).toEqual([]);
});

test('weather page every wx pages: the cams stay mounted, then come back on the next page', async ({ page }) => {
  await wallAt(page, DAY);
  await page.goto('/#/wall?rotate=20&wx=1&hls=0&set=all');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  await expect(page.getByTestId('wall-weather')).toHaveCount(0);
  const before = await camsOf(page, 'rotating');
  await expect(page.getByTestId('wall-count')).toContainText('page 1/');

  await page.clock.fastForward(20_000);
  await expect(page.getByTestId('wall-weather')).toBeVisible();
  await expect(page.getByTestId('wall-grid')).toBeHidden();
  await expect(page.getByTestId('wall-count')).toContainText('· weather');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  await expect(page.getByTestId('wall-wx-storm')).toHaveText('No NWS forecast'); // the seed's '{}' NWS payloads
  await expect(page.getByTestId('wall-hourly')).toHaveAttribute('data-mode', 'nws'); // fixtures' empty Open-Meteo
  await expect(page.getByTestId('wall-hourly')).toContainText('showing NWS day/night totals');
  await expect(page.locator('[data-testid="wall-weather"] > [data-testid="wall-turn"]')).toHaveCount(1);
  expect(await belowSafe(page, 'wall-weather')).toEqual([]);

  await page.clock.fastForward(20_000);
  await expect(page.getByTestId('wall-weather')).toHaveCount(0);
  await expect(page.getByTestId('wall-grid')).toBeVisible();
  await expect(page.getByTestId('wall-count')).toContainText('page 2/'); // the next cam page, none skipped
  expect(await camsOf(page, 'rotating')).not.toEqual(before);
});

test('with a week of NWS and hourly models: storm day in the strip, storm headline and hourly lanes', async ({
  page,
}) => {
  await wallAt(page, DAY, { snapshot: (body) => stormSnapshot(body, RESORT_IDS) });
  await page.route('https://api.open-meteo.com/**', (route) =>
    route.fulfill({ contentType: 'application/json', body: OM_BODY }),
  );
  await page.goto('/#/wall?rotate=20&wx=1&hls=0');
  const storm = page.locator('[data-testid="wall-week-col"] [data-storm="true"]');
  await expect(storm).toHaveCount(6);
  await expect(storm.first()).toHaveAttribute('data-date', '2027-01-07');
  await expect(page.getByTestId('wall-week-col').first()).toContainText('17–27″'); // Alta's week, base–summit

  await page.clock.fastForward(20_000);
  await expect(page.getByTestId('wall-wx-storm')).toHaveText('Thu 9.1–14″ · Alta');
  await expect(page.locator('[data-testid="wall-wx-week"] tbody tr')).toHaveCount(6);
  await expect(page.getByTestId('wall-hourly')).toHaveAttribute('data-mode', 'models');
  await expect(page.locator('.wall-hr-svg')).toHaveCount(6);
  await expect(page.getByTestId('wall-hourly')).toContainText('NBM via Open-Meteo');
  expect(await belowSafe(page, 'wall-weather')).toEqual([]);
});

test('a live stake slot with no stream never doubles its -still twin (set=stakes)', async ({ page }) => {
  await wallAt(page, DAY);
  const down = { status: 'offline', online: false, live: null }; // as cams.spec.ts: the DV live slot has no stream
  await patchCams(page, (c) => (c.id === 'deer-valley-ontario-snowstake-live' ? { ...c, ...down } : c));
  await page.goto('/#/wall?set=stakes');
  await expect(page.getByTestId('wall')).toHaveAttribute('data-set', 'stakes');
  // One Ontario cell: the live slot, which shows its -still twin's picture while the stream is down.
  await expect.poll(() => camsOf(page, 'rotating')).toContain('deer-valley-ontario-snowstake-live');
  expect((await camsOf(page, 'rotating')).filter((id) => id?.includes('ontario'))).toHaveLength(1);
});

test('at 19:00 local: night mode, stills only and no video', async ({ page }) => {
  await wallAt(page, NIGHT);
  await page.goto('/#/wall');
  await expect(page.getByTestId('wall')).toHaveAttribute('data-night', 'true');
  await expect(page.getByTestId('wall-roads')).toBeVisible();
  await expect(page.getByTestId('wall-snow')).toBeVisible();
  await expect(page.getByTestId('wall-weather')).toHaveCount(0);
  await expect(page.getByTestId('pick-compact')).toHaveCount(0);
  await expect(page.locator('[data-testid="wall-tile"][data-slot="stake"]').first()).toBeVisible();
  await expect(page.locator('video')).toHaveCount(0);
  await expect(page.locator('iframe')).toHaveCount(0);
});

test('at 06:30 Denver time night mode is off, whatever the browser time zone', async ({ page }) => {
  await wallAt(page, DAWN);
  await page.goto('/#/wall');
  await expect(page.getByTestId('wall-clock')).toContainText('6:30');
  await expect(page.getByTestId('wall')).toHaveAttribute('data-night', 'false');
});

test('a new X-Build on /api/snapshot reloads the wall exactly once', async ({ page }) => {
  await wallAt(page, DAY, { build: 'other' });
  let loads = 0; // document requests: a reload can land before the first page's load event
  let snapshots = 0;
  page.on('request', (req) => {
    if (req.isNavigationRequest() && req.frame() === page.mainFrame()) loads += 1;
  });
  page.on('response', (res) => {
    if (new URL(res.url()).pathname === '/api/snapshot') snapshots += 1;
  });
  // hls=0: a reload while a live HLS player is still loading its playlist surfaces as an unhandled
  // "access control checks" page error on Linux WebKit (CI's phone project), which is noise for this test.
  await page.goto('/#/wall?hls=0');
  // The reloaded page sees the same foreign build too; the 10-min guard keeps it from reloading again.
  await expect.poll(() => [loads, snapshots >= 2]).toEqual([2, true]);
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  await page.waitForTimeout(1500);
  expect(loads).toBe(2);
});

// Review cams#10: two-line reasons were cut through the glyphs or clipped to nothing; CI 2026-12-08: Linux WebKit's
// wider text hid every reason. The first reason always shows (one line, else two, else shortened at a word with …),
// any other whole on one line or not at all, never cut mid-word. "squeezed" stands in for a wider TV text on macOS.
for (const squeezed of [false, true]) {
  test(`pick reasons: the first always shows, none is cut (${squeezed ? 'squeezed' : 'as drawn'})`, async ({
    page,
  }) => {
    // Every row fresh at the pinned clock, as on a real trip day (the seed's rows are weeks old by then).
    const fresh = (body: { forecast: Record<string, { data: unknown }> }) => {
      const ok = new Date(Date.parse(DAY) - 5 * 60_000).toISOString();
      const walk = (o: unknown): void => {
        if (!o || typeof o !== 'object') return;
        const m = o as Record<string, unknown>;
        if ('okAt' in m && 'staleAfterMin' in m) Object.assign(m, { okAt: ok, fetchedAt: ok });
        for (const v of Object.values(m)) walk(v);
      };
      walk(body);
    };
    if (squeezed) {
      await page.addInitScript(() =>
        addEventListener('DOMContentLoaded', () => {
          const style = document.createElement('style');
          style.textContent = '.wall-why { letter-spacing: 0.8px; max-width: 150px; }';
          document.head.append(style);
        }),
      );
    }
    await wallAt(page, DAY, { snapshot: fresh });
    await page.goto('/#/wall?wx=0');
    const why = page.getByTestId('wall-why');
    await expect(why.locator('li').first()).toBeVisible();
    await page.waitForTimeout(300); // the observer refits a frame after layout
    const got = await why.evaluate((ul) => {
      const clip = Math.min(
        ul.getBoundingClientRect().bottom,
        (ul.closest('.wall-pick') as Element).getBoundingClientRect().bottom,
      );
      const lis = [...ul.querySelectorAll('li')].filter((li) => !li.hidden);
      const lineH = Number.parseFloat(getComputedStyle(ul).lineHeight);
      const bad = lis.flatMap((li, i) => {
        const shown = li.textContent ?? '';
        const full = li.dataset.full ?? '';
        const prefix = shown.endsWith('…') ? shown.slice(0, -1) : null;
        const whole =
          shown === full ||
          (i === 0 && prefix !== null && full.startsWith(prefix) && /^[\s,;:·]/.test(full.slice(prefix.length)));
        const fits =
          i === 0 && li.classList.contains('is-wrap')
            ? li.getBoundingClientRect().height <= 2 * lineH + 1
            : li.scrollWidth <= li.clientWidth + 1;
        const inside = i === 0 || li.getBoundingClientRect().bottom <= clip + 0.5;
        return whole && fits && inside ? [] : [`${i}: ${shown}`];
      });
      return { shown: lis.length, firstShown: lis[0] === ul.querySelector('li'), bad };
    });
    expect(got.shown).toBeGreaterThanOrEqual(1);
    expect(got.firstShown).toBe(true);
    expect(got.bad).toEqual([]);
    await expect(page.locator('.wall-side [data-testid="countdown"]')).toHaveCount(0); // a trip day: no countdown
  });
}

test('no countdown beside the preview band before the trip', async ({ page }) => {
  await wallAt(page, '2026-12-20T19:00:00Z'); // a week before the trip: the crew pick is the preview
  await page.goto('/#/wall?wx=0');
  await expect(page.getByTestId('pick-compact')).toContainText('Preview');
  await expect(page.locator('.wall-side [data-testid="countdown"]')).toHaveCount(0);
});
