import { afterEach, describe, expect, it, vi } from 'vitest';
import { siteStatus } from './diff.ts';
import { checkDvSoldOut, soldOutSpans, visibleText } from './dv-sold-out.ts';

// The site alert of deervalley.com/plan-your-trip/tickets-and-passes/ikon-pass, 2026-12-07.
const BANNER =
  '<h3 class="alert-content">Deer Valley’s single-day lift tickets and Ikon Pass reservations are sold out for December 29-31, 2026. Multi-day lift tickets are still available for purchase at this time. Visit our <a href="~/link.aspx">FAQ page</a> for more information.</h3>';
const DEC_8 = Date.parse('2026-12-08T12:00:00-07:00');
const spansOf = (html: string) => soldOutSpans(visibleText(html));

describe('soldOutSpans', () => {
  it('reads the Dec 7 banner and its wording variants (tags inside the dates, "on")', () => {
    const want = { spans: ['2026-12-29..2026-12-31'], skipped: 0 };
    expect(spansOf(BANNER)).toEqual(want);
    expect(spansOf('<p>Ikon Pass reservations are sold out on December 29-31, 2026.</p>')).toEqual(want);
    expect(spansOf('<p>are sold out for <strong>December 29&ndash;31, 2026</strong>.</p>')).toEqual(want);
  });

  it('reads single dates, month-crossing spans and a shared year; counts a trailing span without a year', () => {
    const text = 'are sold out for December 26 and December 31 - January 2, 2027.';
    expect(soldOutSpans(text).spans).toEqual(['2026-12-26..2026-12-26', '2026-12-31..2027-01-02']);
    expect(soldOutSpans('sold out for December 29-31, 2026 and January 2-3.')).toEqual({
      spans: ['2026-12-29..2026-12-31'],
      skipped: 1,
    });
    expect(spansOf('<h3>Ikon Pass reservations are available.</h3>').spans).toEqual([]);
  });
});

describe('checkDvSoldOut', () => {
  afterEach(() => vi.unstubAllGlobals());
  const serve = (body: string) => vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }));

  it('an Imperva script-only 200 page is unreachable and sends nothing', async () => {
    serve(
      '<html><head><META NAME="robots" CONTENT="noindex,nofollow"><script src="/_Incapsula_Resource?SWJIYLWA=5074a744"></script></head><body></body></html>',
    );
    const r = await checkDvSoldOut(DEC_8);
    expect(r.unreachable).toMatch(/without the page text/);
    expect(r.observe).toBeUndefined();
  });

  it('always sends what the banner says; a banner equal to config is ok, a changed one heals', async () => {
    serve(`<html><body>${BANNER}<h1>Ikon Pass</h1></body></html>`);
    const same = await checkDvSoldOut(DEC_8);
    expect([same.observe, siteStatus(same)]).toEqual([{ dvSoldOut: ['2026-12-29..2026-12-31'] }, 'ok']);
    serve('<html><body><h1>Ikon Pass</h1><p>Reservations are open.</p></body></html>'); // banner gone
    const gone = await checkDvSoldOut(DEC_8);
    expect([gone.observe, siteStatus(gone)]).toEqual([{ dvSoldOut: [] }, 'healed']);
  });

  it('ended spans are dropped, so a banner gone after its dates is ok', async () => {
    serve('<html><body><h1>Ikon Pass</h1><p>Reservations are open.</p></body></html>');
    const after = await checkDvSoldOut(Date.parse('2027-01-04T09:00:00-07:00'));
    expect([after.observe, siteStatus(after)]).toEqual([{ dvSoldOut: [] }, 'ok']);
  });

  it('"sold out" with dates that do not parse, or a span without a year, needs code and sends nothing', async () => {
    serve('<html><body><h1>Ikon Pass</h1><p>Ikon reservations are sold out for the holidays.</p></body></html>');
    const vague = await checkDvSoldOut(DEC_8);
    expect([siteStatus(vague), vague.observe]).toEqual(['needs-code', undefined]);
    serve('<html><body><h1>Ikon Pass</h1><p>Sold out for December 29-31, 2026 and January 2-3.</p></body></html>');
    const partial = await checkDvSoldOut(DEC_8);
    expect([siteStatus(partial), partial.observe]).toEqual(['needs-code', undefined]);
  });
});
