// Evening mode (owner decision 2026-12-07): from today's last chair (the seed's '{}' resort rows have no hours, so the
// 16:30 fallback) to midnight the pick card leads with tomorrow's run, and today's pick shrinks to a one-line recap.
// The Dec 26 eve shows a single Dec 27 answer. Runs in every Playwright project.
import { expect, pinTime, test } from './fixtures.ts';

const band = (page: import('@playwright/test').Page) => page.getByTestId('pick').locator('.pick-band');

test("a trip evening leads with tomorrow's pick and recaps today's", async ({ page }) => {
  await pinTime(page, '2027-01-08T04:00:00Z'); // Thu Jan 7, 21:00 MST
  await page.goto('/');
  await expect(band(page)).toContainText('Fri, Jan 8');
  await expect(band(page)).toContainText('Tomorrow');
  await expect(band(page)).not.toContainText("Today's pick");
  await expect(page.getByTestId('pick').locator('.pick-cap').first()).toHaveText('Tonight · forecast');
  await expect(page.locator('#briefing-title')).toHaveText('Evening briefing');
  const recap = page.getByTestId('pick-tomorrow');
  await expect(recap).toContainText("Today's pick · Thu, Jan 7");
  await expect(recap.locator('.pick-tomorrow-why')).toHaveCount(0);
  // Today's resort cards keep today's flag until midnight.
  await expect(page.locator('[data-testid="resort-card"].is-pick .rc-flag')).toContainText("Today's pick");
});

test('before the last chair the card is still today, with the outlook for tomorrow', async ({ page }) => {
  await pinTime(page, '2027-01-07T23:00:00Z'); // Thu Jan 7, 16:00 MST
  await page.goto('/');
  await expect(band(page)).toContainText('Thu, Jan 7');
  await expect(page.getByTestId('pick-tomorrow')).toContainText('Tomorrow outlook (forecast-based) · Fri, Jan 8');
});

test('the Dec 26 eve shows one Dec 27 answer, not a preview beside an outlook', async ({ page }) => {
  await pinTime(page, '2026-12-27T00:00:00Z'); // Sat Dec 26, 17:00 MST
  await page.goto('/');
  await expect(band(page)).toContainText('Sun, Dec 27');
  await expect(band(page)).not.toContainText('Preview');
  await expect(page.getByTestId('pick-tomorrow')).toHaveCount(0);
  await expect(page.getByTestId('pick').locator('#pick-title')).not.toHaveText('');
  // The ★'s spoken words name the same day as the card, on every page that stars the pick.
  await expect(band(page)).toContainText("Tomorrow's pick");
  for (const route of ['#/resort/alta', '#/weather', '#/cams']) {
    await page.goto(`/${route}`);
    await expect(page.getByTestId('jumpbar').locator('.sr-only')).toHaveText("Tomorrow's pick: ");
  }
});
