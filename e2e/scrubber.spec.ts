// Timelapse scrubber (spec §6.3, §8.3): a stake tile's [Timelapse] opens the Scrubber in the cam Lightbox. The frame
// list is stubbed here (no upstream calls) and /api/cams is patched so the tile offers the action whatever the local
// D1 holds; the frame images are external URLs, which fixtures.ts answers with a 1x1 GIF.
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

const CAM = 'snowbird-snowstake';
const N = 8;
const T0 = Date.parse('2026-10-13T19:00:00Z');
const FRAMES = Array.from({ length: N }, (_, i) => {
  const t = T0 + i * 15 * 60_000;
  const full = `https://img.hdrelay.com/frames/8611e276-7ee5-42c0-b8cd-d9e1890e1cd4/default/${t}`;
  return { t, thumb: `${full}/:/rs=h:270`, full };
});

test('a stake tile opens its timelapse; the scrubber lists every frame and ← moves one frame', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/api/cams',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { cams: { id: string; timelapse: unknown }[] };
      for (const c of body.cams) if (c.id === CAM) c.timelapse = { provider: 'hdrelay', available: true };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    },
  );
  const asked: string[] = [];
  await page.route(
    (url) => /^\/api\/stake\/[^/]+\/frames$/.test(url.pathname),
    (route) => {
      asked.push(route.request().url());
      const markers = [{ t: FRAMES[2]?.t, kind: 'last-snow', label: 'Last snow · 1:30 PM' }];
      return route.fulfill({ json: { camId: CAM, provider: 'hdrelay', frames: FRAMES, markers } });
    },
  );
  await page.goto('/');
  const tile = page.getByTestId('stakes').locator(`[data-cam="${CAM}"]`);
  await tile.getByRole('button', { name: /^Timelapse/ }).click();

  const scrubber = page.getByTestId('cam-lightbox').getByTestId('scrubber');
  await expect(scrubber).toHaveAttribute('data-count', String(N));
  await expect(scrubber).toHaveAttribute('data-index', String(N - 1)); // opens on the newest frame
  await expect(scrubber.getByText(`Frame ${N} of ${N} · every`)).toBeVisible(); // 15 min on phones, else 5
  await expect(scrubber.getByRole('button', { name: 'Last snow · 1:30 PM' })).toBeVisible();
  expect(asked).toEqual([expect.stringMatching(new RegExp(`/api/stake/${CAM}/frames\\?hours=24&step=(5|15)$`))]);

  await scrubber.getByRole('slider', { name: 'Timelapse frame' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(scrubber).toHaveAttribute('data-index', String(N - 2));
  await expect(scrubber.getByText(`Frame ${N - 1} of ${N}`)).toBeVisible();
  await page.keyboard.press('Home');
  await expect(scrubber).toHaveAttribute('data-index', '0');
  await page.keyboard.press('ArrowRight');
  await expect(scrubber).toHaveAttribute('data-index', '1');
  await expect(scrubber.getByText('every 15 min')).toBeVisible(); // the frames' real spacing, whatever the step
});

/** Offers CAM's timelapse and serves `frames` with `markers` as its list. */
async function stubTimelapse(page: Page, frames: typeof FRAMES, markers: unknown[] = []) {
  await page.route(
    (url) => url.pathname === '/api/cams',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { cams: { id: string; timelapse: unknown }[] };
      for (const c of body.cams) if (c.id === CAM) c.timelapse = { provider: 'hdrelay', available: true };
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    },
  );
  await page.route(
    (url) => /^\/api\/stake\/[^/]+\/frames$/.test(url.pathname),
    (route) => route.fulfill({ json: { camId: CAM, provider: 'hdrelay', frames, markers } }),
  );
}

// 2026-12-07 review: Alta's "Before clear" and "Cleared" sat 4–5 px apart and Cleared's tap area covered the other.
// Round 2 (iPhone WebKit): a marker's name wrapped the meta line, the centred Lightbox moved the scrubber up, and the
// next tap aimed at a dot landed on the slider. Dots are measured once and tapped where they were, as a finger does.
test('both dots of each clear pair take real taps in any order, before and after a drag', async ({ page }) => {
  const frames = Array.from({ length: 96 }, (_, i) => ({ ...FRAMES[0], t: T0 + i * 15 * 60_000 })) as typeof FRAMES;
  const at = (i: number, min: number) => (frames[i]?.t ?? 0) + min * 60_000;
  const marks = [
    { t: at(25, 13), kind: 'pre-clear', label: 'Before clear · 3:58 AM', i: 25 },
    { t: at(26, 0), kind: 'clear', label: 'Cleared · 4:00 AM', i: 26 },
    { t: at(73, 13), kind: 'pre-clear', label: 'Before clear · 3:58 PM', i: 73 },
    { t: at(74, 0), kind: 'clear', label: 'Cleared · 4:00 PM', i: 74 },
  ];
  await stubTimelapse(page, frames, marks);
  await page.goto('/');
  await page
    .getByTestId('stakes')
    .locator(`[data-cam="${CAM}"]`)
    .getByRole('button', { name: /^Timelapse/ })
    .click();
  const scrubber = page.getByTestId('cam-lightbox').getByTestId('scrubber');
  await expect(scrubber).toHaveAttribute('data-count', '96');
  const touch = await page.evaluate(() => 'ontouchstart' in window);
  const centres = await scrubber.locator('.scrub-mark').evaluateAll((els) =>
    els.map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }),
  );
  const tap = async (k: number) => {
    const c = centres[k];
    if (!c) throw new Error(`mark ${k}`);
    if (touch) await page.touchscreen.tap(c.x, c.y);
    else await page.mouse.click(c.x, c.y);
    await expect(scrubber).toHaveAttribute('data-index', String(marks[k]?.i));
    await expect(scrubber.locator('.scrub-here')).toHaveText(marks[k]?.label ?? '');
  };
  for (const k of [0, 1, 1, 0, 2, 3, 3, 2]) await tap(k); // Before then Cleared, Cleared then Before, both pairs
  expect((centres[1]?.x ?? 0) - (centres[0]?.x ?? 0)).toBeGreaterThanOrEqual(13); // two dots, not one
  const box = await scrubber.getByRole('slider').boundingBox();
  if (!box) throw new Error('slider');
  await page.mouse.move(box.x + box.width * 0.9, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * 0.05, box.y + box.height / 2, { steps: 10 });
  await page.mouse.up();
  await expect.poll(async () => Number(await scrubber.getAttribute('data-index'))).toBeLessThan(15);
  await tap(1); // a dot right after a drag
  await tap(2);
});

// 2026-12-07: a slow frame (Roundshot's pre-sunrise 404s take 10 s) kept the previous picture under the new time.
test('a frame that is still loading never shows the previous frame under its time', async ({ page }) => {
  await stubTimelapse(page, FRAMES);
  const slow = FRAMES[N - 2]?.thumb ?? '';
  // Held until the test lets go: a fixed delay raced the steps below on a loaded machine (the frame is preloaded).
  let release = (): void => {};
  const held = new Promise<void>((r) => {
    release = r;
  });
  await page.route(
    (url) => url.href === slow,
    async (route) => {
      await held;
      await route.fulfill({ contentType: 'image/gif', body: GIF });
    },
  );
  await page.goto('/');
  await page
    .getByTestId('stakes')
    .locator(`[data-cam="${CAM}"]`)
    .getByRole('button', { name: /^Timelapse/ })
    .click();
  const scrubber = page.getByTestId('cam-lightbox').getByTestId('scrubber');
  const img = scrubber.locator('.scrub-img');
  await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
  await expect(scrubber.getByTestId('scrub-loading')).toHaveCount(0);
  await img.evaluate((el) => {
    el.dataset.prev = '1';
  });
  await scrubber.getByRole('slider', { name: 'Timelapse frame' }).focus();
  await page.keyboard.press('ArrowLeft');
  await expect(scrubber).toHaveAttribute('data-index', String(N - 2));
  await expect(scrubber.locator('.scrub-img[data-prev]')).toHaveCount(0);
  expect(await img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(0);
  // 2026-12-07 review: the empty view gave no cue; it says "loading…" (as tile captions do) until the frame lands
  await expect(scrubber.getByTestId('scrub-loading')).toHaveText('loading…');
  release();
  await expect(scrubber.getByTestId('scrub-loading')).toHaveCount(0, { timeout: 10_000 });
});

const GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64');
