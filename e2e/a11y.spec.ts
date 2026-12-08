// Accessibility and the 320 px floor (review 2026-12-07): one h1 and a page-specific document.title per route,
// form selects at least 44 px tall on the phone (WebKit drew a 24 px menulist), and at 320 px ridge names apart, the
// card chevron inside its card and the cam "Play" word clear of the LIVE plate. Every project.
import { expect, pinTime, test } from './fixtures.ts';
import { patchCams } from './wall-at.ts';

const AT = '2026-10-12T15:00:00Z'; // pre-season: the trip-start preview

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

  test('ridge names keep apart and a long status chip keeps the card chevron inside the card', async ({ page }) => {
    await pinTime(page, AT);
    await page.goto('/');
    await expect(page.getByTestId('pick-ridge')).toBeVisible();
    const gaps = await page.evaluate(async () => {
      await document.fonts.ready;
      const text = [...document.querySelectorAll('[data-testid="pick-ridge"] .ridge-name')].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        return range.getBoundingClientRect();
      });
      // names share a line with every second neighbour on phones (ridge.css): gaps between names on one line
      return text.flatMap((t, i) => {
        const next = text.slice(i + 1).find((u) => Math.abs(u.top - t.top) < 3);
        return next ? [next.left - t.right] : [];
      });
    });
    expect(Math.min(...gaps), `gaps ${gaps.map((g) => g.toFixed(1)).join(' ')}`).toBeGreaterThanOrEqual(3);

    // The longest status word a card head carries (evenings): it must wrap inside its chip, not push the chevron out.
    const summaries = page.locator('summary.rc-top');
    await expect(summaries.first()).toBeVisible();
    const overflow = await summaries.evaluateAll((els) =>
      els.map((el) => {
        const word = el.querySelector('.chip-word');
        if (word) word.textContent = 'Closed for the day';
        return el.scrollWidth - el.clientWidth;
      }),
    );
    expect(Math.max(...overflow)).toBeLessThanOrEqual(0);
  });

  test('a live cam tile shows the ▶ without the "Play" word under the LIVE plate', async ({ page }) => {
    await patchCams(page, (c) => ({ ...c, status: 'live' })); // the local seed knows no stream
    await page.goto('/#/cams');
    const tile = page.locator('[data-testid="cam-tile"]:has(.cam-live)').first();
    await expect(tile).toBeVisible();
    await expect(tile.locator('.cam-play-word')).toBeHidden();
  });
});
