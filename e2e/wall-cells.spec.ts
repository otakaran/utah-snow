// What the TV wall's cells hold (spec §8.4; review 2026-12-07): road cams fill the night grid, no cell without a
// picture, no tap hints once the kiosk is idle, no "loading…" under a playing stream, the next page preloaded, and
// "Open anyway" under WALL_MIN_WIDTH. 1920x1080 unless a test says otherwise; console errors fail (fixtures.ts).
import { CORRIDORS } from '../config/roads.ts';
import { expect, test } from './fixtures.ts';
import { camsOf, DAY, NIGHT, patchCams, wallAt } from './wall-at.ts';

test.use({ viewport: { width: 1920, height: 1080 } });

const ROAD_ONLINE = { online: true, status: 'ok' };

test('at night all 9 cells hold a picture: the stakes, then the ★ road cams one corridor at a time', async ({
  page,
}) => {
  await wallAt(page, NIGHT);
  await patchCams(page, (c) => (c.id.startsWith('udot-') ? { ...c, ...ROAD_ONLINE } : c));
  await page.goto('/#/wall?set=all');
  await expect(page.getByTestId('wall')).toHaveAttribute('data-night', 'true');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  const roads = await camsOf(page, 'road');
  expect(roads[0]).toBe(CORRIDORS.lcc.briefingCams[0]);
  expect(roads[1]).toBe(CORRIDORS.bcc.briefingCams[0]);
  expect((await camsOf(page, 'stake')).length + roads.length).toBe(9);
});

// 2026-12-07 review: canyon sets left one cell empty at night and the stakes set four, by day and by night.
for (const [at, night] of [
  [DAY, 'false'],
  [NIGHT, 'true'],
] as const) {
  test(`every set fills all 9 cells with no cam twice (night ${night})`, async ({ page }) => {
    await wallAt(page, at);
    await patchCams(page, (c) => (c.id.startsWith('udot-') ? { ...c, ...ROAD_ONLINE } : c));
    for (const set of ['stakes', 'lcc', 'bcc', 'pc', 'ogden', 'all']) {
      await page.goto(`/#/wall?set=${set}&hls=0&rotate=600`);
      await page.reload(); // a hash change alone keeps the page clock and the first set's state
      await expect(page.getByTestId('wall')).toHaveAttribute('data-night', night);
      await expect(page.getByTestId('wall')).toHaveAttribute('data-set', set);
      await expect(page.getByTestId('wall-tile')).toHaveCount(9);
      const cells = await page
        .getByTestId('wall-tile')
        .evaluateAll((els) => els.map((li) => li.querySelector('[data-cam]')?.getAttribute('data-cam') ?? ''));
      const twin = (id: string) => id.replace(/-(still|live)$/, '');
      expect(cells.filter((id) => id === '')).toEqual([]);
      expect(new Set(cells.map(twin)).size, `${set} ${night} ${cells.join(' ')}`).toBe(9);
    }
  });
}

test('by day no stake shows twice: the featured Solitude stake is not also a rotating cell', async ({ page }) => {
  await wallAt(page, DAY);
  await page.goto('/#/wall?set=bcc&hls=0&rotate=600');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  const cells = [...(await camsOf(page, 'rotating')), ...(await camsOf(page, 'featured'))];
  expect(cells.filter((id) => id?.startsWith('solitude-snowstake'))).toHaveLength(1);
});

test('a cam the Worker has no picture for (still "") never takes a rotating cell', async ({ page }) => {
  await wallAt(page, DAY);
  const none = { status: 'live', still: { card: '', detail: '', wall: '' } };
  await patchCams(page, (c) => (c.id === 'brighton-parking-lot' ? { ...c, ...none } : c));
  await page.goto('/#/wall?set=bcc&hls=0&rotate=5');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  for (let i = 0; i < 4; i++) {
    expect(await camsOf(page, 'rotating')).not.toContain('brighton-parking-lot');
    await page.clock.fastForward(5_000);
  }
});

test('the tap hints fade with the kiosk controls after 3 s without pointer movement', async ({ page }) => {
  await wallAt(page, DAY);
  await page.goto('/#/wall?hls=0&rotate=600');
  const hints = page.locator('[data-testid="wall"] .cam-play');
  await expect(hints.first()).toBeVisible();
  await page.clock.fastForward(3_500);
  await expect(page.getByTestId('wall')).toHaveClass(/wall-idle/);
  await expect
    .poll(() => hints.evaluateAll((els) => els.every((el) => getComputedStyle(el).opacity === '0')))
    .toBe(true);
});

test('a pinned stake playing live has no "loading…" age under it', async ({ page }) => {
  await wallAt(page, DAY);
  await page.goto('/#/wall?hls=2&rotate=600');
  const live = page.locator('[data-slot="pinned"]:has(video)');
  await expect(live.first()).toBeVisible();
  for (const cap of await live.locator('.cam-age').allTextContents()) expect(cap).not.toContain('loading');
});

test('the next page of stills is loaded before the flip', async ({ page }) => {
  await wallAt(page, DAY);
  await page.route(
    (url) => !url.hostname.includes('localhost') && /\.(jpe?g|png|gif)|mqdefault|hqdefault|maxres/i.test(url.href),
    async (route) => {
      await new Promise((r) => setTimeout(r, 1500)); // a slow cam host
      await route.fulfill({ contentType: 'image/gif', body: GIF });
    },
  );
  await page.goto('/#/wall?set=all&hls=0&rotate=10&wx=0');
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  const before = await camsOf(page, 'rotating');
  await page.clock.fastForward(7_000); // the preload starts 3 s before the flip
  await page.waitForTimeout(2_000); // real time for the slow host to answer it
  await page.clock.fastForward(3_000);
  await expect.poll(() => camsOf(page, 'rotating')).not.toEqual(before);
  await page.waitForTimeout(500);
  const loaded = await page
    .locator('[data-slot="rotating"] img.cam-img')
    .evaluateAll((els) =>
      els.map((el) => (el as HTMLImageElement).complete && (el as HTMLImageElement).naturalWidth > 0),
    );
  expect(loaded).toEqual(loaded.map(() => true));
});

test('under 1280 px the launcher offers "Open anyway", which opens the wall zoomed to fit', async ({ page }) => {
  await page.setViewportSize({ width: 1180, height: 820 }); // an iPad in landscape
  await wallAt(page, DAY);
  await page.goto('/#/wall?hls=0');
  await expect(page.getByTestId('wall-launch')).toBeVisible();
  await page.getByTestId('wall-force').click();
  await expect(page).toHaveURL(/force=1/);
  await expect(page.getByTestId('wall-tile')).toHaveCount(9);
  const box = await page.getByTestId('wall').boundingBox();
  expect(box?.width ?? 0).toBeLessThanOrEqual(1180 + 1);
});

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
