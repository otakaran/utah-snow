import { describe, expect, it } from 'vitest';
import type { OmLocation } from '../open-meteo.ts';
import raw from './fixtures/20261207-nbm.json?raw';
import { fixNbmSnow, nbmBlockLengths } from './nbm-snow.ts';

// Open-Meteo, 2026-12-07 ~07:00Z: Alta from the app URL (snowfall/precipitation only), NBM at Snoqualmie and Mt Baker;
// 2026-12-08 04:00Z (GMT labels, 02Z run whose hourly part ends at 14Z): NBM at Mt Baker and Mt Washington.
const capture = JSON.parse(raw) as Record<'alta' | 'snoqualmie' | 'baker' | 'bakerSeam' | 'washingtonSeam', OmLocation>;
const MST = -25200;
const NOT_BEFORE = '2026-12-08T00:00'; // a day after the fetch, in Denver
const KEY = 'snowfall_ncep_nbm_conus';
const hours = (date: string): string[] =>
  Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
const series = (loc: OmLocation): number[] => loc.hourly[KEY] as number[];
const lengths = (loc: OmLocation): number[] =>
  nbmBlockLengths(loc.hourly.time, loc.hourly[KEY] as number[], MST, NOT_BEFORE);

function loc(time: string[], snow: (number | null)[], daily: Record<string, (number | null)[]> = {}): OmLocation {
  const dates = [...new Set(time.map((t) => t.slice(0, 10)))];
  return {
    latitude: 0,
    longitude: 0,
    elevation: 0,
    utc_offset_seconds: MST,
    hourly: { time, [KEY]: snow },
    daily: { time: dates, ...daily },
  };
}

describe('fixNbmSnow (review weather#01)', () => {
  it('keeps the hourly part and spreads 6-hour block totals over their hours', () => {
    const time = [...hours('2026-12-10'), ...hours('2026-12-11')];
    const varying = Array.from({ length: 36 }, (_, i) => (i % 5) / 100); // Dec 10 00:00 .. Dec 11 11:00
    const snow = [...varying, ...Array(6).fill(0.228), ...Array(6).fill(0.217)]; // local 12-17 and 18-23 MST
    const fixed = fixNbmSnow(loc(time, snow, { snowfall_sum_ncep_nbm_conus: [0.7, 2.7] }), '2026-12-10T00:00');
    expect(series(fixed).slice(0, 36)).toEqual(varying);
    expect(series(fixed)[36]).toBe(0.038);
    expect(series(fixed)[47]).toBeCloseTo(0.0362, 4);
    const day2 = series(fixed)
      .slice(24)
      .reduce((a, b) => a + b, 0);
    expect(fixed.daily.snowfall_sum_ncep_nbm_conus).toEqual([0.7, Math.round(day2 * 1000) / 1000]); // Dec 10 untouched
  });

  it('brings the Dec 7 capture of Alta from 2.858″ to about 0.48″ on Fri Dec 11', () => {
    const fixed = fixNbmSnow(capture.alta, NOT_BEFORE);
    const daily = fixed.daily.snowfall_sum_ncep_nbm_conus as number[];
    expect(capture.alta.daily.snowfall_sum_ncep_nbm_conus).toContain(2.858);
    expect(daily[4]).toBeCloseTo(0.476, 2);
    expect(daily[5]).toBeCloseTo(0.5, 2); // Sat: 3.0 / 6
    expect(fixed.hourly.snowfall_ecmwf_ifs).toBe(capture.alta.hourly.snowfall_ecmwf_ifs); // other models untouched
  });

  it('leaves equal hourly values inside the first day alone (Snoqualmie: 8 equal hours on Dec 7)', () => {
    const fixed = series(fixNbmSnow(capture.snoqualmie, NOT_BEFORE));
    const len = lengths(capture.snoqualmie);
    expect(fixed.slice(0, 24)).toEqual(series(capture.snoqualmie).slice(0, 24));
    expect(len.indexOf(6)).toBeGreaterThanOrEqual(24);
    expect(len.slice(42)).toEqual(Array(len.length - 42).fill(6)); // every block from Dec 8 18:00 on
  });

  it('stops at the first block that varies (Mt Baker: hourly to Dec 8 11:00)', () => {
    const len = lengths(capture.baker);
    expect(len.slice(0, 36).every((l) => l === 1)).toBe(true);
    expect(len.slice(36).every((l) => l === 6)).toBe(true);
  });

  it('spreads the repeated tail where the hourly part ends inside a block (live 02Z run, 2026-12-08)', () => {
    for (const raw of [capture.bakerSeam, capture.washingtonSeam]) {
      const t = raw.hourly.time;
      const len = nbmBlockLengths(
        t,
        raw.hourly[KEY] as number[],
        0,
        '2026-12-09T04:00',
        raw.hourly.precipitation_ncep_nbm_conus as number[],
      );
      const at = (label: string) => len[t.indexOf(label)];
      expect([at('2026-12-09T13:00'), at('2026-12-09T14:00')]).toEqual([1, 1]); // last hourly values
      expect([at('2026-12-09T15:00'), at('2026-12-09T18:00')]).toEqual([4, 4]); // the 4-hour tail of 13-18Z
      expect([at('2026-12-09T19:00'), at('2026-12-10T00:00'), at('2026-12-11T23:00')]).toEqual([6, 6, 6]);
      expect(len.slice(0, t.indexOf('2026-12-09T15:00')).every((l) => l === 1)).toBe(true);
    }
    const fixed = series(fixNbmSnow(capture.bakerSeam, '2026-12-09T04:00'));
    expect(fixed[capture.bakerSeam.hourly.time.indexOf('2026-12-09T16:00')]).toBe(0.131); // 0.524 / 4
  });

  it('divides 3-hour blocks by 3 and changes nothing without a repeat', () => {
    const time = hours('2026-12-12');
    const snow = [...Array(12).fill(0), 0.3, 0.3, 0.3, 0.6, 0.6, 0.6, ...Array(6).fill(0.12)]; // 12-14, 15-17 MST
    const fixed = series(fixNbmSnow(loc(time, snow), '2026-12-12T00:00'));
    expect(fixed.slice(12, 24)).toEqual([0.1, 0.1, 0.1, 0.2, 0.2, 0.2, ...Array(6).fill(0.02)]);
    const varying = loc(time, [...Array(23).fill(0), 0.2]);
    expect(fixNbmSnow(varying, '2026-12-12T00:00')).toBe(varying);
  });
});
