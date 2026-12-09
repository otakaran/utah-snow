import { describe, expect, it } from 'vitest';
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { observationError, soldOutInForce } from './observe.ts';
import { parkingCal } from './parking.ts';
import { DAY, isoUtc } from './time.ts';

const NOW = Date.parse('2026-12-09T22:00:00Z');
const at = isoUtc;

describe('soldOutInForce', () => {
  it('a fresh observation wins over config, with its own date', () => {
    const sold = soldOutInForce({ observedAt: at(NOW - DAY), spans: ['2027-01-15..2027-01-17'] }, NOW);
    expect(sold).toEqual({ spans: ['2027-01-15..2027-01-17'], asOf: '2026-12-08', observed: true });
    const day = parkingCal('deer-valley', '2027-01-16', sold);
    expect(day.soldOut).toBe(true);
    expect(day.notes.join(' ')).toMatch(/sold out \(deervalley\.com, Dec 8\)/);
    expect(parkingCal('deer-valley', '2026-12-30', sold).soldOut).toBe(false); // config's span is not in force
  });

  it('a fresh empty observation means nothing is sold out', () => {
    const sold = soldOutInForce({ observedAt: at(NOW - 3600_000), spans: [] }, NOW);
    expect(sold.spans).toEqual([]);
    expect(parkingCal('deer-valley', '2026-12-30', sold).soldOut).toBe(false);
  });

  it('a stale or missing observation falls back to config', () => {
    const config = { spans: LIFT_RESERVATION['deer-valley'].soldOut, asOf: '2026-12-06', observed: false };
    expect(soldOutInForce({ observedAt: at(NOW - 4 * DAY), spans: [] }, NOW)).toEqual(config);
    expect(soldOutInForce(null, NOW)).toEqual(config);
    expect(soldOutInForce(undefined, NOW)).toEqual(config);
  });
});

describe('observationError', () => {
  const ok = { v: 1, yt: { solitude: [{ id: 'Yblyfl97Mhc', title: 'Summit Express Lift Line' }] } };

  it('accepts a full body and partial ones', () => {
    expect(observationError(ok)).toBeNull();
    expect(observationError({ v: 1 })).toBeNull();
    expect(observationError({ v: 1, dvSoldOut: [], watch: { Alta: 'ok', Solitude: 'needs-code' } })).toBeNull();
  });

  it('rejects every violation', () => {
    const bad: unknown[] = [
      null,
      { v: 2 },
      { v: 1, extra: true },
      { v: 1, yt: { alta: [] } }, // not a YouTube resort
      { v: 1, yt: { solitude: [{ id: 'short', title: 'x' }] } },
      { v: 1, yt: { solitude: [{ id: 'Yblyfl97Mhc', title: 'x'.repeat(201) }] } },
      { v: 1, yt: { solitude: Array.from({ length: 41 }, () => ({ id: 'Yblyfl97Mhc', title: '' })) } },
      { v: 1, dvSoldOut: ['2026-12-31..2026-12-29'] },
      { v: 1, dvSoldOut: ['2026-12-29'] }, // spans only
      { v: 1, dvSoldOut: Array.from({ length: 21 }, () => '2026-12-29..2026-12-29') },
      { v: 1, watch: { Alta: 'drift' } },
      { v: 1, watch: { ['x'.repeat(41)]: 'ok' } },
      { v: 1, watch: Object.fromEntries(Array.from({ length: 21 }, (_, i) => [`s${i}`, 'ok'])) },
    ];
    for (const b of bad) expect(observationError(b), JSON.stringify(b)).not.toBeNull();
  });
});
