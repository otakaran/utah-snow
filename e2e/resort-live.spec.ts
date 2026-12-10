// Live resort lines on a trip morning (review daystate#00, parking#00): the status word on the briefing card and the
// resort head agree and follow the clock, and this morning's lot state and staff banner show under the head (and as
// the card's parking chip). The seed stores '{}' per resort, so /api/snapshot gets one in-season Alta row fetched
// five minutes before the pinned clock, status 'ok' whatever the local row says (an offseason row greys the chip).
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';

type Block = { data: unknown; meta: Record<string, unknown> };

/** Pins the clock at `iso` and serves Alta in season with every lift closed overnight, its lot full and a banner. */
async function altaAt(page: Page, iso: string): Promise<void> {
  const ms = Date.parse(iso);
  const ok = new Date(ms - 5 * 60_000).toISOString();
  await page.clock.setFixedTime(ms);
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const headers: Record<string, string> = { ...res.headers(), date: new Date(ms).toUTCString() };
    if (new URL(route.request().url()).pathname !== '/api/snapshot' || res.status() !== 200) {
      return route.fulfill({ response: res, headers });
    }
    const snap = (await res.json()) as { resorts: Record<string, Block> };
    const alta = snap.resorts.alta as Block;
    alta.meta = { ...alta.meta, fetchedAt: ok, okAt: ok, asOf: ok, status: 'ok', failCount: 0 };
    const list = [{ id: 'collins', name: 'Collins', state: 'scheduled', raw: '', opensAt: '09:15', closesAt: '16:30' }];
    alta.data = {
      ...{ id: 'alta', season: 'open', seasonOpenedAt: '2026-11-25T09:15:00-07:00', operatingToday: true },
      snow: { overnightIn: 6, new24hIn: 8, baseDepthIn: 60, reportAt: ok, reportIsToday: true, area: 'primary' },
      weather: { summitWindMph: 12, summitGustMph: 20, windDir: 'NW', src: 'alta', obsAt: ok },
      lifts: { open: 0, hold: 0, scheduled: 1, total: 5, list },
      trails: { open: 40, total: 116, groomed: null },
      ...{ gates: [], parking: { state: 'full', raw: 'Full' }, alerts: ['Collins on wind hold until 10:00.'] },
    };
    delete headers['content-length'];
    delete headers['content-encoding'];
    delete headers.etag;
    return route.fulfill({ response: res, headers, body: JSON.stringify(snap) });
  });
}

test('before first chair the card and the head both read Opens 9:15 AM; the lot and banner show', async ({ page }) => {
  await altaAt(page, '2027-01-09T15:40:00Z'); // Sat Jan 9, 08:40 MST
  await page.goto('/');
  const card = page.locator('[data-testid="resort-card"][data-resort="alta"]');
  await expect(card.locator('.rc-top .chip-word')).toHaveText('Opens 9:15 AM');
  await expect(card.locator('.rc-tag').first()).toHaveText('P · Lot full');
  // each snow label starts under its own number (a stray align-self pushed them to the right edge, 2026-12-09)
  if (await card.evaluate((el) => el.matches('details:not([open])'))) await card.locator('summary').click();
  const off = await card.locator('.rc-snow div').evaluateAll((els) =>
    els.map((d) => {
      const left = (q: string) => d.querySelector(q)?.getBoundingClientRect().left ?? Number.NaN;
      return Math.abs(left('dt') - left('dd'));
    }),
  );
  expect(off.length).toBeGreaterThan(0);
  expect(Math.max(...off)).toBeLessThanOrEqual(1);
  await page.goto('/#/resort/alta');
  const head = page.getByTestId('head');
  await expect(head.locator('.chip-word').first()).toHaveText('Opens 9:15 AM');
  await expect(head.getByTestId('live-lot')).toHaveText('· Lot full');
  await expect(head.getByTestId('resort-alerts')).toHaveText('Collins on wind hold until 10:00.');
});

test('after last chair the word is Closed for the day on both surfaces', async ({ page }) => {
  await altaAt(page, '2027-01-10T06:15:00Z'); // Sat Jan 9, 23:15 MST
  await page.goto('/');
  const card = page.locator('[data-testid="resort-card"][data-resort="alta"]');
  await expect(card.locator('.rc-top .chip-word')).toHaveText('Closed for the day');
  await page.goto('/#/resort/alta');
  await expect(page.getByTestId('head').locator('.chip-word').first()).toHaveText('Closed for the day');
});
