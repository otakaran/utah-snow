// The pick card's six ridge names on phones, the one set of ridge-name checks (reviews 2026-11-01, 2026-12-07/08):
// below 460 px every second name sits a line lower (ridge.css), so names on one line are two columns apart. Every
// name stays whole on one line, any two on one line keep 6 px plus 8 px of slack (Linux Chromium draws ~8 px wider
// per pair than macOS, and CI runs Linux), and none runs past the ridge. At 320 px the check also runs with the
// webfont blocked (the fallback face) and with +0.4 px letter-spacing. Measured 2026-12-08 (macOS Chromium and
// WebKit), smallest same-line gap: 320 px 34 / 25 / 27 px (webfont / fallback / +0.4 px), 375 px 57 / 49 / 51,
// 393 px 64 / 56 / 58; outer names 15-18 px inside the ridge. At 320 px the card heads keep one height.
import { expect, pinTime, test } from './fixtures.ts';

const AT = '2026-10-12T15:00:00Z'; // pre-season: the trip-start preview
const SLACK = 8;
type Mode = 'webfont' | 'fallback' | 'spaced';
const CASES: [number, Mode][] = [
  [320, 'webfont'],
  [320, 'fallback'],
  [320, 'spaced'],
  [375, 'webfont'],
  [393, 'webfont'],
  [430, 'webfont'],
];

for (const [width, mode] of CASES) {
  test(`ridge names at ${width} px (${mode}): whole, apart on a line, inside the ridge`, async ({
    page,
    allowErrors,
  }) => {
    await page.setViewportSize({ width, height: 800 });
    await pinTime(page, AT);
    if (mode === 'fallback') {
      allowErrors.push(/Failed to load resource|ERR_FAILED|woff/); // the blocked font files
      await page.route(/\.woff2?(\?|$)/, (r) => r.abort());
    }
    await page.goto('/');
    await expect(page.getByTestId('pick-ridge')).toBeVisible();
    if (mode === 'spaced') await page.addStyleTag({ content: '.ridge-name { letter-spacing: 0.4px !important; }' });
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
    }
  });
}
