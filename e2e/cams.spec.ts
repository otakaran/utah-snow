// #/cams and the resort page's jump row (spec §8.3, §8.7): Deer Valley shows its Ontario stake once when the live
// slot has no stream (/api/cams is patched to say so, as production does today), an offline YouTube cam has a
// picture-less tile whose tap says so, message signs are captioned, every resort section leads with a stake hero
// tile, and the jump buttons and resort links go where they say.
import { expect, test } from './fixtures.ts';
import { patchCams } from './wall-at.ts';

const RESORTS = ['alta', 'snowbird', 'brighton', 'solitude', 'deer-valley', 'snowbasin'] as const;
const DV_LIVE = 'deer-valley-ontario-snowstake-live';

test('cams: Deer Valley shows one Ontario stake tile when its live slot has no stream', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/api/cams',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { cams: { id: string }[] };
      const down = { status: 'offline', online: false, live: null };
      body.cams = body.cams.map((c) => (c.id === DV_LIVE ? { ...c, ...down } : c));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    },
  );
  await page.goto('/#/cams');
  const dv = page.getByTestId('cams-deer-valley');
  await expect(dv.locator('[data-cam^="deer-valley-ontario"]')).toHaveCount(1);
  const ids = await dv.getByTestId('cam-tile').evaluateAll((els) => els.map((el) => el.getAttribute('data-cam')));
  expect(new Set(ids).size).toBe(ids.length);
});

test('cams: an offline YouTube cam shows no picture, and a tap says so instead of opening an empty box', async ({
  page,
}) => {
  const id = 'solitude-moonbeam-parking';
  await page.route(
    (url) => url.pathname === '/api/cams',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { cams: { id: string }[] };
      const down = { status: 'offline', online: false, still: { card: '', detail: '', wall: '' } }; // as the Worker sends it
      body.cams = body.cams.map((c) => (c.id === id ? { ...c, ...down } : c));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    },
  );
  await page.goto('/#/cams');
  const tile = page.locator(`[data-testid="cam-tile"][data-cam="${id}"]`);
  await expect(tile).toHaveAttribute('data-status', 'offline');
  await expect(tile.locator('.cam-empty')).toHaveText('No preview');
  await expect(tile.locator('.cam-age')).toHaveText('offline, no picture');
  await expect(tile.locator('.cam-img')).toHaveCount(0);
  await tile.locator('.cam-hit').click();
  const box = page.getByTestId('cam-lightbox');
  await expect(box).toContainText('No picture right now');
  await expect(box.getByRole('link', { name: 'Source page' })).toBeVisible();
  await expect(box.locator('img')).toHaveCount(0);
});

test('cams: a live YouTube cam with no preview picture gets a play face and says why in its caption', async ({
  page,
}) => {
  const id = 'solitude-moonbeam-parking';
  await page.route(
    (url) => url.pathname === '/api/cams',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { cams: { id: string }[] };
      const poster = { status: 'live', online: true, still: { card: '', detail: '', wall: '' } }; // a static poster
      body.cams = body.cams.map((c) => (c.id === id ? { ...c, ...poster } : c));
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    },
  );
  await page.goto('/#/cams');
  const tile = page.locator(`[data-testid="cam-tile"][data-cam="${id}"]`);
  await expect(tile.getByTestId('cam-face')).toHaveText('Watch live');
  await expect(tile.locator('.cam-age')).toHaveText('live stream only');
  await expect(tile.locator('.cam-play')).toHaveCount(0);
});

// 2026-12-09: the browser's own loading="lazy" margin fetched 44 stills (4.2 MB) on a phone before any scroll.
test('cams: a still far below the fold is requested only once it nears the screen', async ({ page }) => {
  await page.goto('/#/cams');
  await expect(page.locator('.cam-img').first()).toBeVisible();
  const last = page.getByTestId('cam-tile').last();
  await expect(last.locator('.cam-img')).toHaveCount(0);
  await last.scrollIntoViewIfNeeded();
  await expect(last.locator('.cam-img')).toHaveCount(1);
});

// A phone's two gallery columns (about 176 px) load the card still: Prism's 360 px, not its 300 KB 1080 px one.
test('cams: phone gallery columns load the card-size still, wider screens the detail one', async ({ page }) => {
  await page.goto('/#/cams');
  const img = page.getByTestId('cams-alta').locator('li:not(.cam-lead) [data-kind="prism"] .cam-img').first();
  await img.scrollIntoViewIfNeeded();
  const phone = (page.viewportSize()?.width ?? 0) < 600;
  await expect(img).toHaveAttribute('src', phone ? /\/360\.jpg/ : /\/1080\.jpg/);
});

test('cams: road message signs are captioned as signs', async ({ page }) => {
  await page.goto('/#/cams');
  const signs = page.locator('[data-testid="cam-tile"][data-kind="udot_vms"]');
  await expect(signs).toHaveCount(3);
  for (const sign of await signs.all()) await expect(sign.locator('.cam-extra')).toHaveText('Message sign');
});

test('cams: every resort section leads with a stake hero tile twice the width of the next', async ({ page }) => {
  await page.goto('/#/cams');
  for (const id of RESORTS) {
    const tiles = page.getByTestId(`cams-${id}`).locator('.cam-gallery > li');
    await expect(tiles.first()).toHaveClass(/cam-hero/);
    const [hero, next] = [await tiles.nth(0).boundingBox(), await tiles.nth(1).boundingBox()];
    expect(hero && next && hero.width > next.width * 1.5, id).toBe(true);
  }
});

test('jump bars scroll to their section; resort chips link to the other resorts', async ({ page }) => {
  await page.goto('/#/cams');
  await page.getByTestId('jumpbar').getByRole('button', { name: 'Roads' }).click();
  await expect(page.getByTestId('cams-road-lcc').locator('.sec-h')).toBeInViewport();

  await page.goto('/#/resort/alta');
  await page.getByTestId('jumpbar').getByRole('button', { name: 'Parking' }).click();
  await expect(page.getByTestId('info').locator('.sec-h')).toBeInViewport();
  await page.getByTestId('jumpbar').getByRole('link', { name: 'Snowbird' }).click();
  await expect(page).toHaveURL(/#\/resort\/snowbird$/);
  await expect(page.getByTestId('head')).toContainText('Snowbird');
});

// 2026-12-07 review: offline, a tapped HDRelay stake said "Live video does not play in this browser".
test('a live cam tapped while offline says it needs a connection', async ({
  page,
  context,
  browserName,
  allowErrors,
}) => {
  allowErrors.push(/ERR_INTERNET_DISCONNECTED/); // the hls.js chunk request
  if (browserName === 'webkit') return; // iPhones play HLS natively: there is no hls.js chunk to fail
  await page.goto('/#/cams');
  const tile = page.locator('[data-testid="cam-tile"][data-cam="snowbird-snowstake"]').first();
  await expect(tile).toBeVisible();
  await context.setOffline(true);
  await tile.locator('.cam-media button').first().click();
  await expect(tile.locator('.cam-note')).toHaveText('Live video needs a connection – tap to retry');
  await context.setOffline(false);
});

// 2026-12-07: open resorts read "1 off-season" (a seasonal YouTube slot not streaming), and the resort page counted
// every registry cam ("8 cams" over 6 tiles).
test('cam counts are the tiles shown, and a seasonal slot reads "not streaming"', async ({ page }) => {
  await patchCams(page, (c) => (c.id === 'brighton-great-western' ? { ...c, status: 'seasonal-off', live: null } : c));
  await page.goto('/#/cams');
  const sub = page.getByTestId('cams-brighton').locator('.sec-sub');
  await expect(sub).toContainText(/\d+ cams · \d+ more not streaming/);
  await expect(sub).not.toContainText('off-season');

  await page.goto('/#/resort/brighton');
  const cams = page.getByTestId('cams');
  await expect(cams.getByTestId('cam-tile').first()).toBeVisible();
  const n = Number((await cams.locator('.sec-sub').textContent())?.match(/^(\d+) cams/)?.[1]);
  await expect(cams.getByTestId('cam-tile')).toHaveCount(n);
});
