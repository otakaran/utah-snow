import { describe, expect, it } from 'vitest';
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { soldOutSpans } from './dv-sold-out.ts';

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
