// The pick card's six ridge names on phones (review 2026-12-08): every name on one line, and names sharing a line
// at least 6 px apart, also with a font that draws a few px wider (Linux). Below 460 px every second name sits a
// line lower. The resort cards' heads keep one height at 320 px, the status chip on one line.
import { expect, test } from './fixtures.ts';

for (const width of [320, 375, 393, 430]) {
  test(`ridge names at ${width} px: one line each, 6 px apart on a line`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/');
    const names = page.locator('#pick .ridge-name');
    await expect(names).toHaveCount(6);
    const m = await names.evaluateAll((els) =>
      els.map((n) => {
        const r = document.createRange();
        r.selectNodeContents(n);
        const rects = [...r.getClientRects()];
        const left = Math.min(...rects.map((x) => x.left));
        const right = Math.max(...rects.map((x) => x.right));
        return {
          lines: new Set(rects.map((x) => Math.round(x.top))).size,
          top: Math.round(rects[0]?.top ?? 0),
          left,
          right,
        };
      }),
    );
    expect(m.map((x) => x.lines)).toEqual([1, 1, 1, 1, 1, 1]);
    const slack = 8; // a wider fallback font (Linux draws ~8 px wider per pair)
    for (const [i, a] of m.entries()) {
      const b = m.slice(i + 1).find((x) => Math.abs(x.top - a.top) < 3);
      if (b) expect(b.left - a.right - slack, `${i} to its neighbour on the line`).toBeGreaterThanOrEqual(6);
    }
    if (width === 320) {
      const heads = await page
        .locator('summary.rc-top')
        .evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
      expect(new Set(heads).size).toBe(1);
    }
  });
}
