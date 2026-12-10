// Accessibility and the 320 px floor (review 2026-12-07): one h1 and a page-specific document.title per route,
// form selects at least 44 px tall on the phone (WebKit drew a 24 px menulist), and at 320 px the card chevron inside
// its card and the cam "Play" word clear of the LIVE plate (ridge names: ridge.spec.ts). Every project.
import { expect, pinTime, test } from './fixtures.ts';
import { patchCams } from './wall-at.ts';

const AT = '2026-10-12T15:00:00Z'; // pre-season: the trip-start preview

test('a pointer over a button turns its edge accent, as nav links get a cue', async ({ page }) => {
  await page.goto('/#/settings');
  const btn = page.locator('.btn:not(.btn-primary):not(:disabled)').first();
  await expect(btn).toBeVisible();
  if (!(await page.evaluate(() => matchMedia('(hover: hover)').matches))) return; // touch screens keep the resting look
  const accent = await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = 'var(--accent)';
    document.body.append(probe);
    return getComputedStyle(probe).color;
  });
  await btn.hover();
  await expect(btn).toHaveCSS('border-color', accent);
});

test('every route has exactly one h1 and its own document.title', async ({ page }) => {
  const routes: [string, string][] = [
    ['/', 'Utah Snow'],
    ['/#/cams', 'Cams · Utah Snow'],
    ['/#/weather', 'Weather · Utah Snow'],
    ['/#/tracker', 'Tracker · Utah Snow'],
    ['/#/settings', 'Settings · Utah Snow'],
    ['/#/resort/alta', 'Alta · Utah Snow'],
  ];
  for (const [url, title] of routes) {
    await page.goto(url);
    await expect(page).toHaveTitle(title);
    await expect(page.locator('main h1')).toHaveCount(1);
  }
  await page.goto('/');
  await expect(page.locator('a.rc-link[aria-label="Alta details"]')).toHaveCount(1); // folded on phones
  await expect(page.getByRole('region', { name: 'Snow stakes', exact: true })).toBeVisible();
});

test('every form select is a 44 px tap target', async ({ page }) => {
  for (const url of ['/#/tracker', '/#/settings']) {
    await page.goto(url);
    const selects = page.locator('main .field select:visible');
    await expect(selects.first()).toBeVisible();
    const heights = await selects.evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
    expect(Math.min(...heights), `${url} ${heights.join(' ')}`).toBeGreaterThanOrEqual(44);
  }
});

test.describe('320 px', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('a long status chip keeps the card chevron inside the card', async ({ page }) => {
    await pinTime(page, AT);
    await page.goto('/');
    // The longest status word a card head carries (evenings): the chip stays on one line, the chevron in the card.
    const summaries = page.locator('summary.rc-top');
    await expect(summaries.first()).toBeVisible();
    const got = await summaries.evaluateAll((els) =>
      els.map((el) => {
        const word = el.querySelector('.chip-word');
        if (word) word.textContent = 'Closed for the day';
        const name = el.querySelector('.rc-name') as HTMLElement;
        const chip = el.querySelector('.chip')?.getBoundingClientRect().left ?? 0;
        return {
          overflow: el.scrollWidth - el.clientWidth,
          room: chip - name.getBoundingClientRect().left - name.scrollWidth,
        };
      }),
    );
    expect(Math.max(...got.map((g) => g.overflow))).toBeLessThanOrEqual(0);
    // ... and no name runs into it (SNOWBASIN met it by 9 px, 2026-12-09), with 8 px for Linux's wider text
    expect(Math.min(...got.map((g) => g.room))).toBeGreaterThanOrEqual(8);
  });

  test('a live cam tile shows the ▶ without the "Play" word under the LIVE plate', async ({ page }) => {
    await patchCams(page, (c) => ({ ...c, status: 'live' })); // the local seed knows no stream
    await page.goto('/#/cams');
    const tile = page.locator('[data-testid="cam-tile"]:has(.cam-live)').first();
    await expect(tile).toBeVisible();
    await expect(tile.locator('.cam-play-word')).toBeHidden();
  });
});
