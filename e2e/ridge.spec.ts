// The pick card's six ridge names on phones, the one set of ridge-name checks (reviews 2026-11-01, 2026-12-07/08):
// below 460 px every second name sits a line lower (ridge.css), so names on one line are two columns apart. Every
// name stays whole on one line, any two on one line keep 6 px plus 8 px of slack (Linux Chromium draws ~8 px wider
// per pair than macOS, and CI runs Linux), and none runs past the ridge. At 320 px the check also runs with +0.8 px
// letter-spacing, the macOS stand-in for Linux's wider text (the Barlow webfont is self-hosted: a fallback face shows
// for a flash at most, so it is not checked). Measured 2026-12-08 (macOS Chromium and WebKit), smallest same-line
// gap with the webfont / +0.8 px: 320 px 41 / 28, 375 px 62 / 46, 393 px 66 / 53; outer names 8 px inside the ridge.
// At 320 px the card heads keep one height. Then: snow falling behind the ridge, quiet zeros.
import { expect, pinTime, seedStorage, test } from './fixtures.ts';
import { weatherAt } from './weather-fixture.ts';

const AT = '2026-10-12T15:00:00Z'; // pre-season: the trip-start preview
const SLACK = 8;
type Mode = 'webfont' | 'spaced';
const CASES: [number, Mode][] = [
  [320, 'webfont'],
  [320, 'spaced'],
  [375, 'webfont'],
  [393, 'webfont'],
  [430, 'webfont'],
];

for (const [width, mode] of CASES) {
  test(`ridge names at ${width} px (${mode}): whole, apart on a line, inside the ridge`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await pinTime(page, AT);
    await page.goto('/');
    await expect(page.getByTestId('pick-ridge')).toBeVisible();
    if (mode === 'spaced') await page.addStyleTag({ content: '.ridge-name { letter-spacing: 0.8px !important; }' });
    const got = await page.evaluate(async () => {
      await document.fonts.ready;
      const box = (document.querySelector('[data-testid="pick-ridge"]') as HTMLElement).getBoundingClientRect();
      const text = [...document.querySelectorAll('[data-testid="pick-ridge"] .ridge-name')].map((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const rects = [...range.getClientRects()];
        return { r: range.getBoundingClientRect(), lines: new Set(rects.map((x) => Math.round(x.top))).size };
      });
      const gaps = text.flatMap(({ r: a }, i) =>
        text
          .slice(i + 1)
          .flatMap(({ r: b }) => (Math.abs(a.top - b.top) < 4 ? [Math.max(b.left - a.right, a.left - b.right)] : [])),
      );
      const inside = text.every(({ r }) => r.left >= box.left + 4 && r.right <= box.right - 4);
      return {
        gaps,
        inside,
        rows: new Set(text.map(({ r }) => Math.round(r.top))).size,
        lines: text.map((t) => t.lines),
      };
    });
    expect(got.lines).toEqual([1, 1, 1, 1, 1, 1]);
    expect(got.rows).toBe(2);
    const min = Math.min(...got.gaps);
    expect(min - SLACK, `same-line gaps ${got.gaps.map((g) => g.toFixed(1)).join(' ')}`).toBeGreaterThanOrEqual(6);
    expect(got.inside).toBe(true);
    if (width === 320 && mode === 'webfont') {
      const heads = await page
        .locator('summary.rc-top')
        .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      expect(new Set(heads).size).toBe(1);
      // no name runs into its status chip (SNOWBASIN met "Closed for the day" by 9 px, 2026-12-09), with Linux's slack
      const room = await page.locator('summary.rc-top').evaluateAll((els) =>
        els.map((s) => {
          const n = s.querySelector('.rc-name') as HTMLElement;
          return (
            (s.querySelector('.chip')?.getBoundingClientRect().left ?? 0) -
            n.getBoundingClientRect().left -
            n.scrollWidth
          );
        }),
      );
      expect(Math.min(...room) - SLACK).toBeGreaterThanOrEqual(0);
      // a section title keeps its line: a long sub-line drops under the rule instead (ui.css .sec-h)
      const title = page.getByTestId('roads').locator('.sec-title');
      expect(await title.evaluate((el) => el.getClientRects().length)).toBe(1);
    }
  });
}

const ALL = ['alta', 'snowbird', 'brighton', 'solitude', 'deer-valley', 'snowbasin'];

// Fresh snow at the pick (tonight's forecast, the evening before a trip day): flakes drift behind the peaks, never
// under reduced motion or in data saver.
test('snow falls behind the ridge when the pick has fresh snow, not under reduced motion or data saver', async ({
  page,
}) => {
  await weatherAt(page, {
    iso: '2027-01-06T01:30:00Z',
    ids: ['alta', 'snowbird', 'brighton', 'solitude', 'deer-valley', 'snowbasin'],
  });
  await page.goto('/');
  const flakes = page.getByTestId('pick-ridge').locator('.ridge-snow');
  await expect(flakes).toHaveCount(1);
  expect(await flakes.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe('none');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await expect(flakes).toBeHidden();
  await seedStorage(page, { 'utahsnow.dataSaver': 'on' });
  await page.reload();
  await expect(page.getByTestId('pick-ridge')).toBeVisible();
  await expect(flakes).toHaveCount(0);
});

// Zeros recede: a dry amount in the alternatives prints quiet, so the first real number on the page pops.
test('a dry night prints its zeros quiet in the alternatives', async ({ page }) => {
  await weatherAt(page, { ids: ALL });
  await page.goto('/');
  const alts = page.locator('.pick-alt-in');
  await expect(alts.first()).toBeVisible();
  for (const a of await alts.all()) {
    if ((await a.textContent()) === '0″') await expect(a).toHaveClass(/is-dry/);
  }
  await expect(page.locator('.pick-alt-in.is-dry').first()).toHaveCSS('text-shadow', 'none');
});
