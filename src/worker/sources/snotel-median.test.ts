import { describe, expect, it } from 'vitest';
import live from './fixtures/snotel-median/20261207-live.json?raw';
import { parseSnotelMedian, SNOTEL_MEDIAN_URL, snotelMedianDue } from './snotel-median.ts';
import { ValidationError } from './types.ts';

describe('snotel-median (AWDB daily WTEQ with medians, maintenance 08Z)', () => {
  it('one GET for the five `median: true` stations, due at 08Z only', () => {
    expect(SNOTEL_MEDIAN_URL).toContain('stationTriplets=766:UT:SNTL,366:UT:SNTL,628:UT:SNTL,814:UT:SNTL,332:UT:SNTL&');
    expect(SNOTEL_MEDIAN_URL).toContain('duration=DAILY&beginDate=-3&endDate=0&centralTendencyType=MEDIAN');
    expect([Date.UTC(2026, 11, 7, 8, 45), Date.UTC(2026, 11, 7, 9, 45)].map(snotelMedianDue)).toEqual([true, false]);
  });

  it('live 2026-12-07: the newest day with a value and a median per station', () => {
    const r = parseSnotelMedian(live);
    expect(r['766:UT:SNTL']).toEqual({ date: '2026-12-06', sweIn: 8, medianIn: 6.2 });
    expect(r['628:UT:SNTL']).toEqual({ date: '2026-12-06', sweIn: 3.2, medianIn: 4.2 });
    expect(Object.keys(r)).toHaveLength(5);
  });

  it('validation gate: no station with a value and a median throws', () => {
    expect(() => parseSnotelMedian('[]')).toThrow(ValidationError);
    expect(() => parseSnotelMedian('<html>')).toThrow(ValidationError);
  });
});
