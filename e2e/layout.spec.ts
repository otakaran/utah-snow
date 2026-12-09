// Layout stability (the phone audit's CLS): every /api answer is held back until the first paint has been measured,
// then released. The header row keeps its height and the nav its top whether the data is there or not (the "I am"
// chip, or for a set "I am" the [Crew | As me] toggle, holds its slot while the tracker loads), and on a phone the
// waiting pick card keeps about its data height with no empty ridge. pinTime's pattern pins the clock; the hold
// handler, registered last, runs first.
import type { Page } from '@playwright/test';
import { expect, pinTime, seedStorage, test } from './fixtures.ts';

const AT = '2026-10-12T15:00:00Z'; // pre-season: the trip-start preview

/** Pins the clock to AT and holds every /api request until the returned function is called. */
async function holdApi(page: Page): Promise<() => void> {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await pinTime(page, AT);
  await page.route('**/api/**', async (route) => {
    await gate;
    await route.fallback();
  });
  return release;
}

/** Header and pick boxes once every font in use has loaded. */
async function boxes(page: Page) {
  return page.evaluate(async () => {
    await document.fonts.ready;
    const box = (sel: string) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
    const pick = document.getElementById('pick');
    return {
      row: box('.hdr-row')?.height ?? null,
      nav: box('.app-nav')?.top ?? null,
      fresh: box('[data-testid="global-fresh"]')?.width ?? null,
      band: box('.pick-band')?.height ?? null,
      pick: pick?.getBoundingClientRect().height ?? null,
      pickMin: pick ? getComputedStyle(pick).minHeight : null,
    };
  });
}

test('a first visit: the header keeps its height and the nav its top when the data lands', async ({ page }) => {
  const release = await holdApi(page);
  await page.goto('/');
  await expect(page.getByTestId('pick')).toContainText('Waiting for data…');
  await expect(page.getByTestId('iam-chip').locator('select')).toBeDisabled();
  const before = await boxes(page);
  release();
  await expect(page.locator('#pick-title')).not.toHaveText('Waiting for data…');
  await expect(page.getByTestId('iam-chip').locator('select')).toBeEnabled();
  await expect(page.getByTestId('global-fresh').locator('.fresh')).not.toHaveAttribute('data-badge', 'grey');
  const after = await boxes(page);
  expect(after.row).toBe(before.row);
  expect(after.nav).toBe(before.nav);
  expect(after.fresh).toBe(before.fresh);
});

// A returning crew member: the cached snapshot paints the pick at once, the tracker (not cached) lands later.
test('"I am" already chosen: no chip, and [Crew | As me] holds its place while the tracker loads', async ({
  page,
  request,
}) => {
  const snap = await (await request.get('/api/snapshot')).json();
  await seedStorage(page, { 'utahsnow.me': 'otakar0001', 'utahsnow.snap': snap });
  const release = await holdApi(page);
  await page.goto('/');
  await expect(page.locator('.pick-who')).toHaveText('Loading the crew…');
  await expect(page.getByTestId('iam-chip')).toHaveCount(0);
  await expect(page.getByTestId('pick-view')).toBeVisible();
  const before = await boxes(page);
  release();
  await expect(page.locator('.pick-who')).toContainText(/Crew pick · \d+ going/);
  await expect(page.getByTestId('pick-view')).toBeVisible();
  const after = await boxes(page);
  expect(after.row).toBe(before.row);
  expect(after.nav).toBe(before.nav);
  expect(after.band).toBe(before.band);
});

// 2026-11-15: one resort report timing out twice put a red "Down" on every page while 34 of 35 sources were green.
// The header now counts it ("1 source down", "1 down" on a phone) in the box it reserves, and the Resorts heading
// says how many reports are affected.
test('one source down: the header counts it in the same box, and the section says 1 of 6', async ({ page }) => {
  const ms = Date.parse(AT);
  let down = false;
  await page.clock.setFixedTime(ms);
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const headers: Record<string, string> = { ...res.headers(), date: new Date(ms).toUTCString() };
    if (!down || new URL(route.request().url()).pathname !== '/api/snapshot' || res.status() !== 200) {
      return route.fulfill({ response: res, headers });
    }
    const snap = (await res.json()) as {
      sources: { source: string; status: string; failCount: number }[];
      resorts: Record<string, { meta: { status: string; failCount: number } }>;
    };
    const bad = { status: 'error', failCount: 2 };
    for (const s of snap.sources) if (s.source === 'resort:snowbasin') Object.assign(s, bad);
    if (snap.resorts.snowbasin) Object.assign(snap.resorts.snowbasin.meta, bad);
    delete headers['content-length'];
    delete headers['content-encoding'];
    return route.fulfill({ response: res, headers, body: JSON.stringify(snap) });
  });
  const fresh = page.getByTestId('global-fresh').locator('.fresh');
  await page.goto('/');
  await expect(fresh).toHaveAttribute('data-badge', 'green');
  const ok = await boxes(page);
  down = true;
  await page.reload();
  await expect(fresh).toHaveAttribute('data-badge', 'red');
  await expect(fresh).toContainText('1 source down');
  await expect(fresh.locator('.fresh-short')).toHaveText('1 down');
  await expect(page.getByTestId('resorts').locator('.cond-src')).toContainText('1 of 6 down');
  const bad = await boxes(page);
  expect(bad.row).toBe(ok.row);
  expect(bad.nav).toBe(ok.nav);
  expect(bad.fresh).toBe(ok.fresh);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

// 2026-11-15: from 420 to 540 px the wordmark and the base chip's long label came back while the phone row had no
// room for them: the wordmark ran into the date and the chip was cut to "C…" (430 px, the large iPhones).
test.describe('large phone width', () => {
  test.use({ viewport: { width: 430, height: 932 } });

  test('the header pieces keep clear of each other and the base chip shows its whole label', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByTestId('global-fresh').locator('.fresh')).not.toHaveAttribute('data-badge', 'grey');
    const got = await page.evaluate(async () => {
      await document.fonts.ready;
      const brand = document.querySelector('.app-brand')?.getBoundingClientRect();
      const date = document.createRange();
      date.selectNode(document.querySelector('.clock-date')?.firstChild as Node); // the date's own text
      const chip = [...document.querySelectorAll('.hdr-chip-text')].find((el) => el.getClientRects().length > 0);
      return {
        gap: date.getBoundingClientRect().left - (brand?.right ?? Number.NaN),
        cut: chip ? chip.scrollWidth - chip.clientWidth : Number.NaN,
        chip: chip?.textContent,
      };
    });
    expect(got.gap, `brand to date gap ${got.gap.toFixed(1)} px`).toBeGreaterThanOrEqual(8);
    expect(got.cut, `base chip "${got.chip}" cut by ${got.cut} px`).toBeLessThanOrEqual(1); // 1 px: rounding
  });
});

test.describe('phone width', () => {
  test.use({ viewport: { width: 393, height: 659 } });

  test('the waiting pick card holds its data height without an empty ridge, then fits its content', async ({
    page,
  }) => {
    const release = await holdApi(page);
    await page.goto('/');
    const pick = page.getByTestId('pick');
    await expect(pick).toContainText('Waiting for data…');
    await expect(page.getByTestId('pick-ridge')).toBeHidden();
    const waiting = await boxes(page);
    expect(waiting.pickMin).toBe('760px');
    expect(waiting.pick).toBeGreaterThanOrEqual(760);
    release();
    await expect(page.getByTestId('pick-ridge')).toBeVisible();
    const data = await boxes(page);
    expect(data.pickMin).not.toBe('760px');
    expect(data.row).toBe(waiting.row);
    expect(data.nav).toBe(waiting.nav);
  });

  // 2026-11-01: the outer mountains lost their outer slopes to the ridge's overflow: hidden, and a later column's
  // slope painted over the pick's peak. Mountains are 1.5 columns wide, so this is checked where two overlap.
  test('every ridge mountain fits inside the ridge and the pick peak paints over its neighbour', async ({ page }) => {
    await pinTime(page, AT);
    await page.goto('/');
    await expect(page.getByTestId('pick-ridge')).toBeVisible();
    const got = await page.evaluate(async () => {
      await document.fonts.ready;
      const ridge = document.querySelector('[data-testid="pick-ridge"]') as HTMLElement;
      const box = ridge.getBoundingClientRect();
      const mtns = [...ridge.querySelectorAll('.ridge-mtn')].map((m) => m.getBoundingClientRect());
      const peaks = [...ridge.querySelectorAll('.ridge-pk')];
      const i = peaks.findIndex((p) => p.classList.contains('is-pick'));
      const b = mtns[i];
      let front: boolean | null = null;
      if (b) {
        // a point near the base on the side of a neighbour, inside both triangles: the pick must win
        const x = i < peaks.length - 1 ? b.left + b.width * 0.8 : b.left + b.width * 0.2;
        const y = b.top + b.height * 0.95;
        front = document.elementFromPoint(x, y)?.closest('.ridge-pk')?.classList.contains('is-pick') ?? false;
      }
      return { left: box.left, right: box.right, mtns: mtns.map((m) => [m.left, m.right]), front };
    });
    expect(got.mtns).toHaveLength(6);
    for (const [left, right] of got.mtns) {
      expect(left).toBeGreaterThanOrEqual(got.left - 0.5);
      expect(right).toBeLessThanOrEqual(got.right + 0.5);
    }
    expect(got.front).toBe(true);
  });

  // 2026-11-01: a 0″ hill was a 6 px sliver with a white cap smear, and the pick's 4 px one-column underline sat as a
  // pedestal under its 1.5-column peak (ridge names: ridge.spec.ts). The mountains are SVGs since 2026-11-22: a snow
  // cap is a `.ridge-cap` polygon.
  test('dry hills carry no cap and the pick line spans its base', async ({ page }) => {
    await pinTime(page, AT);
    await page.goto('/');
    await expect(page.getByTestId('pick-ridge')).toBeVisible();
    const got = await page.evaluate(async () => {
      await document.fonts.ready;
      const peaks = [...document.querySelectorAll('[data-testid="pick-ridge"] .ridge-pk')];
      const hills = peaks.map((p) => {
        const mtn = p.querySelector('.ridge-mtn') as HTMLElement;
        const num = (p.querySelector('.ridge-num') as HTMLElement).textContent ?? '';
        return {
          dry: num === '0″' || num === '—',
          capped: mtn.querySelector('.ridge-cap') !== null,
          height: mtn.getBoundingClientRect().height,
        };
      });
      const pick = peaks.find((p) => p.classList.contains('is-pick'));
      const line = pick?.querySelector('.ridge-name')?.getBoundingClientRect();
      const base = pick?.querySelector('.ridge-mtn')?.getBoundingClientRect();
      const lineWidth = line && base ? [line.left - base.left, line.right - base.right] : null;
      return {
        hills,
        lineWidth,
        lineThick: pick ? getComputedStyle(pick.querySelector('.ridge-name') as HTMLElement).borderTopWidth : null,
        nameHeights: peaks.map((p) => (p.querySelector('.ridge-name') as HTMLElement).getBoundingClientRect().height),
      };
    });
    for (const hill of got.hills) expect(hill.capped).toBe(!hill.dry);
    // 2026-11-22: a dry hill is a hill (26 px of the 72 px ridge), not the 6 px sliver six dry resorts used to draw
    expect(Math.min(...got.hills.map((h) => h.height))).toBeGreaterThanOrEqual(20);
    expect(got.lineWidth?.[0]).toBeCloseTo(0, 0);
    expect(got.lineWidth?.[1]).toBeCloseTo(0, 0);
    expect(got.lineThick).toBe('2px');
    // every name box is the same height, so the ground line is one straight line
    expect(new Set(got.nameHeights.map((h) => Math.round(h))).size).toBe(1);
  });
});

// The font swap: the faces the first paint uses are preloaded, and Barlow Condensed waits behind a metric-matched
// stand-in (styles/fonts.css), so the display text keeps its width when the real face lands.
test('fonts: first-paint faces are preloaded and the display face falls back to a matched stand-in', async ({
  page,
}) => {
  await page.goto('/');
  const got = await page.evaluate(() => ({
    preload: [...document.querySelectorAll('link[rel="preload"][as="font"]')].map((l) => l.getAttribute('href')),
    stack: getComputedStyle(document.querySelector('.app-nav a') as Element).fontFamily,
    faces: [...document.fonts].map((f) => f.family.replaceAll('"', '')),
  }));
  for (const face of ['barlow-condensed-900', 'barlow-condensed-800', 'barlow-400']) {
    expect(got.preload).toContain(`/fonts/${face}.woff2`);
  }
  expect(got.stack.replaceAll('"', '')).toMatch(/^Barlow Condensed, Barlow Condensed Fallback,/);
  expect(got.faces).toContain('Barlow Condensed Fallback');
});
