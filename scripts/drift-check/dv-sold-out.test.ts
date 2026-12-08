import { afterEach, describe, expect, it, vi } from 'vitest';
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { renderReport } from './diff.ts';
import { checkDvSoldOut, soldOutSpans } from './dv-sold-out.ts';

// The site alert of deervalley.com/plan-your-trip/tickets-and-passes/ikon-pass, 2026-12-07.
const BANNER =
  '<h3 class="alert-content">Deer Valley’s single-day lift tickets and Ikon Pass reservations are sold out for December 29-31, 2026. Multi-day lift tickets are still available for purchase at this time. Visit our <a href="~/link.aspx">FAQ page</a> for more information.</h3>';

describe('soldOutSpans', () => {
  it('reads the Dec 7 banner as the config spans', () => {
    expect(soldOutSpans(BANNER)).toEqual(['2026-12-29..2026-12-31']);
    expect(soldOutSpans(BANNER)).toEqual([...LIFT_RESERVATION['deer-valley'].soldOut]);
  });

  it('reads single dates, month-crossing spans and a shared year; nothing without a banner', () => {
    const text = 'are sold out for December 26 and December 31 - January 2, 2027.';
    expect(soldOutSpans(text)).toEqual(['2026-12-26', '2026-12-31..2027-01-02']);
    expect(soldOutSpans('<h3>Ikon Pass reservations are available.</h3>')).toEqual([]);
  });
});

describe('checkDvSoldOut', () => {
  afterEach(() => vi.unstubAllGlobals());
  const serve = (body: string) => vi.stubGlobal('fetch', async () => new Response(body, { status: 200 }));

  it('an Imperva script-only 200 page is unreachable, never drift', async () => {
    serve(
      '<html><head><META NAME="robots" CONTENT="noindex,nofollow"><script src="/_Incapsula_Resource?SWJIYLWA=5074a744"></script></head><body></body></html>',
    );
    const r = await checkDvSoldOut();
    expect(r.unreachable).toMatch(/without the page text/);
    expect(renderReport([r], 'x').drift).toBe(false);
  });

  const DEC_8 = Date.parse('2026-12-08T12:00:00-07:00');

  it('the real page drifts only when its spans differ from the config', async () => {
    serve(`<html><body>${BANNER}<h1>Ikon Pass</h1></body></html>`);
    expect(renderReport([await checkDvSoldOut(DEC_8)], 'x').drift).toBe(false);
    serve('<html><body><h1>Ikon Pass</h1><p>Reservations are open.</p></body></html>'); // banner gone
    const gone = await checkDvSoldOut(DEC_8);
    expect(gone.unreachable).toBeUndefined();
    expect(renderReport([gone], 'x').drift).toBe(true);
  });

  // Without this the weekly check reported drift every Monday from Jan 4 until someone edited the config.
  it('a banner gone after its dates have passed is not drift', async () => {
    serve('<html><body><h1>Ikon Pass</h1><p>Reservations are open.</p></body></html>');
    const after = await checkDvSoldOut(Date.parse('2027-01-04T09:00:00-07:00'));
    expect(renderReport([after], 'x').drift).toBe(false);
    const lastDay = await checkDvSoldOut(Date.parse('2026-12-31T09:00:00-07:00'));
    expect(renderReport([lastDay], 'x').drift).toBe(true);
  });
});
