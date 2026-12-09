// Briefing chrome (owner decisions): the first-chair countdown under the title, the phone-only jump bar that shows
// once the pick card has scrolled away (7 chips that fit 375 px, the on-screen section marked), the Wall nav item
// only from WALL_MIN_WIDTH (1280 px), resort cards folded on phones, and the avalanche stand-in zones when UAC has
// no ratings (the seed's avalanche row is empty). Runs in every Playwright project.
import { WALL_MIN_WIDTH } from '../config/wall.ts';
import { expect, pinTime, test } from './fixtures.ts';

test('the briefing head counts the days to first chair before the trip', async ({ page }) => {
  await pinTime(page, '2026-10-12T15:00:00Z'); // 9 AM MDT, 76 days before Dec 27
  await page.goto('/');
  await expect(page.getByTestId('header').getByTestId('countdown')).toHaveText('76 days to first chair');
});

test('phones get a jump bar once the pick card has scrolled away; Wall leaves the nav below 1280 px', async ({
  page,
}) => {
  await page.goto('/');
  await expect(page.getByTestId('forecast')).toBeVisible();
  const width = page.viewportSize()?.width ?? 0;
  const bar = page.getByTestId('jumpbar');
  await expect(bar).toBeHidden();
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Wall' })).toBeVisible({
    visible: width >= WALL_MIN_WIDTH,
  });
  await page.evaluate('window.scrollBy(0, document.getElementById("pick").getBoundingClientRect().bottom + 10)');
  if (width >= 900) {
    await expect(bar).toBeHidden();
    return;
  }
  await expect(bar).toBeVisible();
  const anim = () => page.locator('.brief-jump').evaluate((el) => getComputedStyle(el).animationName);
  expect(await anim()).toBe('drop-in'); // the bar arrives with a cue (base.css motion scale), none under reduced motion
  await page.emulateMedia({ reducedMotion: 'reduce' });
  expect(await anim()).toBe('none');
  const fits = () => bar.evaluate((el) => el.scrollWidth <= el.clientWidth);
  await expect(bar.locator('.jump')).toHaveCount(7);
  await expect(bar.getByRole('link', { name: 'Weather' })).toHaveAttribute('href', '#/weather');
  expect(await fits()).toBe(true);
  const roads = bar.getByRole('button', { name: 'Roads' });
  await roads.click();
  await expect(page.getByTestId('roads').locator('.sec-h')).toBeInViewport();
  await expect(roads).toHaveAttribute('aria-current', 'true');
  await expect(bar.locator('[aria-current]')).toHaveCount(1);
  await page.setViewportSize({ width: 375, height: 667 });
  await expect(bar).toBeVisible();
  expect(await fits()).toBe(true);
});

// 2026-11-15: under six PRE-SEASON chips the heading and the card feet said "Off-season · 3 min ago".
test('before opening day the Resorts heading and the cards say Pre-season, not Off-season', async ({ page }) => {
  await page.route(
    (url) => url.pathname === '/api/snapshot',
    async (route) => {
      const res = await route.fetch();
      const snap = (await res.json()) as { resorts: Record<string, { data: object; meta: { status: string } }> };
      for (const block of Object.values(snap.resorts)) {
        block.data = { ...block.data, season: 'preseason' };
        block.meta.status = 'offseason'; // as the Worker stores a pre-season report
      }
      const headers = { ...res.headers() };
      delete headers['content-length'];
      delete headers['content-encoding'];
      delete headers.etag;
      await route.fulfill({ response: res, headers, body: JSON.stringify(snap) });
    },
  );
  await page.goto('/');
  const resorts = page.getByTestId('resorts');
  await expect(resorts.locator('.cond-src')).toContainText('Pre-season');
  await expect(resorts.locator('.rc-foot .fresh:visible').first()).toContainText('Pre-season');
  await expect(resorts).not.toContainText('Off-season');
});

// Where the list is one column (below 720 px) each card is a <details>: only the pick starts open, and a closed card
// mounts no hero, so its still is first requested when the card is opened. Wider, six plain open articles.
test('resort cards fold on phones: only the pick is open and a closed card requests no hero still', async ({
  page,
}) => {
  const images: string[] = [];
  page.on('request', (r) => {
    if (r.resourceType() === 'image') images.push(r.url());
  });
  await page.goto('/');
  const cards = page.getByTestId('resort-card');
  await expect(cards).toHaveCount(6);
  await expect(page.locator('[data-testid="resort-card"].is-pick')).toHaveCount(1);
  const folded = page.locator('details[data-testid="resort-card"]');
  if ((page.viewportSize()?.width ?? 0) >= 720) {
    await expect(folded).toHaveCount(0);
    await expect(cards.locator('.rc-hero [data-testid="cam-tile"]')).toHaveCount(6);
    for (const card of await cards.all()) await expect(card.locator('.rc-link')).toBeVisible();
    return;
  }
  await expect(folded).toHaveCount(6);
  await expect(page.locator('details.is-pick[data-testid="resort-card"][open]')).toHaveCount(1);
  const closed = page.locator('details[data-testid="resort-card"]:not([open])');
  await expect(closed).toHaveCount(5);
  await expect(closed.locator('img')).toHaveCount(0);
  const id = await closed.first().getAttribute('data-resort');
  const card = page.locator(`[data-testid="resort-card"][data-resort="${id}"]`);
  const summary = card.locator('summary');
  expect((await summary.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  const before = [...images];
  await summary.click();
  await expect(card).toHaveJSProperty('open', true);
  const hero = card.locator('.rc-hero img');
  await expect(hero).toHaveAttribute('src', /^https?:/);
  const base = (u: string) => {
    const url = new URL(u);
    return url.origin + url.pathname;
  };
  expect(before.map(base)).not.toContain(base((await hero.getAttribute('src')) ?? ''));
  await expect(card.locator('.rc-link')).toBeVisible();
});

// 2026-12-07: Back from a resort page always landed on the top of the briefing (the route's scrollTo(0, 0) ran after
// the browser's own restore).
test('Back from a resort page returns the briefing to where the reader left it', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByTestId('forecast')).toBeVisible();
  const link = page.locator('[data-testid="resort-card"] a.rc-link:visible').first();
  await link.scrollIntoViewIfNeeded();
  const before = await page.evaluate(() => scrollY);
  expect(before).toBeGreaterThan(100);
  await link.click();
  await expect(page.getByTestId('head')).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeLessThan(5);
  await page.goBack();
  await expect(page.getByTestId('forecast')).toBeVisible();
  await expect.poll(() => page.evaluate((y) => Math.abs(scrollY - y), before)).toBeLessThan(50);
});

// 2026-12-07 review: the resort page's own scrollTo(0, 0) ran after the router restored its place.
test('a resort page keeps its place on Back and reload; a new resort starts at the top', async ({ page }) => {
  const y = () => page.evaluate(() => Math.round(scrollY));
  await page.goto('/');
  await expect(page.getByTestId('forecast')).toBeVisible();
  await page.evaluate(() => scrollTo(0, 600));
  await page.evaluate(() => {
    location.hash = '#/resort/alta';
  });
  await expect(page.getByTestId('head')).toContainText('Alta');
  await expect.poll(y).toBe(0);
  await expect(page.getByTestId('info')).toBeVisible();
  const want = await page.evaluate(() => Math.min(1200, document.documentElement.scrollHeight - innerHeight - 10));
  expect(want).toBeGreaterThan(300);
  await page.evaluate((v) => scrollTo(0, v), want);
  await page.evaluate(() => {
    location.hash = '#/weather?r=alta';
  });
  await expect.poll(y).toBe(0);
  await page.goBack();
  await expect.poll(async () => Math.abs((await y()) - want)).toBeLessThan(50);
  await page.reload();
  await expect(page.getByTestId('head')).toBeVisible();
  await expect.poll(async () => Math.abs((await y()) - want)).toBeLessThan(50);
  await page.evaluate(() => {
    location.hash = '#/resort/snowbird';
  });
  await expect(page.getByTestId('head')).toContainText('Snowbird');
  await expect.poll(y).toBe(0);
});

// 2026-12-07 review: on WebKit, Back -> Forward -> Back put the briefing at the resort page's y (hashchange already
// carried the target's scroll position) and a reload kept it.
test('Back and Forward across briefing, resort and weather keep three places, reloads included', async ({ page }) => {
  const y = () => page.evaluate(() => Math.round(scrollY));
  const at = async (want: number) => expect.poll(async () => Math.abs((await y()) - want)).toBeLessThan(50);
  const scrollMost = async (want: number) => {
    const v = await page.evaluate((w) => Math.min(w, document.documentElement.scrollHeight - innerHeight - 10), want);
    await page.evaluate((top) => scrollTo(0, top), v);
    return v;
  };
  const go = async (hash: string, ready: string) => {
    await page.evaluate((h) => {
      location.hash = h;
    }, hash);
    await expect(page.getByTestId(ready)).toBeVisible();
    await at(0);
  };
  await page.goto('/');
  await expect(page.getByTestId('forecast')).toBeVisible();
  const b = await scrollMost(1500);
  await go('#/resort/alta', 'info');
  const r = await scrollMost(900);
  await go('#/weather?r=alta', 'weather');
  const w = await scrollMost(600);
  // three places far enough apart to tell apart (the weather page is short at 1920x1080)
  const [lo = 0, mid = 0, hi = 0] = [b, r, w].sort((p, q) => p - q);
  expect([lo > 50, mid - lo > 100, hi - mid > 100]).toEqual([true, true, true]);

  const back = page.goBack.bind(page);
  const fwd = page.goForward.bind(page);
  for (const [move, want] of [
    [back, r],
    [back, b],
    [fwd, r],
    [fwd, w],
    [back, r],
    [back, b],
    [fwd, r],
    [back, b],
  ] as const) {
    await move();
    await at(want);
    await page.reload();
    await at(want);
  }
});

// 2026-12-07 wave-1 review: Back/Forward between two resorts' weather pages kept the current y (one "page" to the
// router), so the entry's own place was lost in Chromium.
test("Back and Forward between two resorts' weather pages restore each place", async ({ page }) => {
  const y = () => page.evaluate(() => Math.round(scrollY));
  const at = async (want: number) => expect.poll(async () => Math.abs((await y()) - want)).toBeLessThan(50);
  const scrollMost = (want: number) =>
    page.evaluate((w) => {
      scrollTo(0, Math.min(w, document.documentElement.scrollHeight - innerHeight - 10));
      return Math.round(scrollY);
    }, want);
  const size = page.viewportSize();
  if (size && size.height > 700) await page.setViewportSize({ width: size.width, height: 600 }); // room to scroll
  await page.goto('/#/weather?r=alta');
  await expect(page.getByTestId('weather')).toBeVisible();
  const a = await scrollMost(500);
  await page.evaluate(() => {
    location.hash = '#/weather?r=snowbird';
  });
  await expect(page.locator('[data-testid="weather"]')).toBeVisible();
  const s = await scrollMost(a > 150 ? a - 150 : a + 150);
  expect(Math.abs(a - s)).toBeGreaterThan(100);
  await page.goBack();
  await at(a);
  await page.goForward();
  await at(s);
});

test('avalanche shows both UAC zones with the labelled scale and links even without ratings', async ({ page }) => {
  await page.goto('/');
  const zones = page.getByTestId('avalanche').getByTestId('avy-zone');
  await expect(zones).toHaveCount(2);
  await expect(zones.first()).toContainText('Salt Lake');
  await expect(zones.first().getByRole('link', { name: /UAC Salt Lake forecast/ })).toBeVisible();
  await expect(zones.first().locator('.cond-seg')).toHaveCount(5);
});
