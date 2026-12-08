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
const PKEY = 'precipitation_ncep_nbm_conus';
const hours = (date: string): string[] =>
  Array.from({ length: 24 }, (_, h) => `${date}T${String(h).padStart(2, '0')}:00`);
const series = (loc: OmLocation): (number | null)[] => loc.hourly[KEY] as (number | null)[];
const lengths = (loc: OmLocation, offset = MST, notBefore = NOT_BEFORE): number[] =>
  nbmBlockLengths(loc.hourly.time, series(loc), offset, notBefore, loc.hourly[PKEY] as (number | null)[]);
const fill = <T>(n: number, v: T): T[] => Array(n).fill(v);
/** Real hourly precipitation never repeats: 0.001, 0.002, 0.003, 0.001 … */
const varyingPrecip = (n: number): number[] => Array.from({ length: n }, (_, i) => ((i % 3) + 1) / 1000);

function loc(
  time: string[],
  snow: (number | null)[],
  precip: (number | null)[],
  daily: Record<string, (number | null)[]> = {},
): OmLocation {
  const dates = [...new Set(time.map((t) => t.slice(0, 10)))];
  return {
    latitude: 0,
    longitude: 0,
    elevation: 0,
    utc_offset_seconds: MST,
    hourly: { time, [KEY]: snow, [PKEY]: precip },
    daily: { time: dates, ...daily },
  };
}

/** Alta's capture with six real hours replaced from Dec 8 06:00 MST (inside the 6-hour part's reach). */
function altaWith(snow: number[], precip: number[]): { loc: OmLocation; at: number } {
  const l = structuredClone(capture.alta);
  const at = l.hourly.time.indexOf('2026-12-08T06:00');
  (l.hourly[KEY] as number[]).splice(at, 6, ...snow);
  (l.hourly[PKEY] as number[]).splice(at, 6, ...precip);
  return { loc: l, at };
}

describe('fixNbmSnow (review weather#01)', () => {
  it('keeps the hourly part and spreads 6-hour block totals over their hours', () => {
    const time = [...hours('2026-12-10'), ...hours('2026-12-11')];
    const varying = Array.from({ length: 36 }, (_, i) => (i % 5) / 100); // Dec 10 00:00 .. Dec 11 11:00
    const snow = [...varying, ...fill(6, 0.228), ...fill(6, 0.217)]; // local 12-17 and 18-23 MST
    const precip = [...varyingPrecip(36), ...fill(6, 0.004), ...fill(6, 0.004)];
    const daily = { snowfall_sum_ncep_nbm_conus: [0.7, 2.7] };
    const fixed = fixNbmSnow(loc(time, snow, precip, daily), '2026-12-10T00:00');
    expect(series(fixed).slice(0, 36)).toEqual(varying);
    expect(series(fixed)[36]).toBe(0.038);
    expect(series(fixed)[47]).toBeCloseTo(0.0362, 4);
    const day2 = (series(fixed).slice(24) as number[]).reduce((a, b) => a + b, 0);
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

  it('never divides equal real hourly snow whose precipitation varies (six 0.02″ hours; 0,0,0,.03,.03,.03)', () => {
    for (const snow of [fill(6, 0.02), [0, 0, 0, 0.03, 0.03, 0.03]]) {
      const { loc: l, at } = altaWith(snow, [0, 0.001, 0.002, 0.001, 0.002, 0.003]);
      expect(series(fixNbmSnow(l, '2026-12-08T00:06')).slice(at, at + 6)).toEqual(snow);
    }
  });

  it('leaves equal hourly values inside the first day alone (Snoqualmie: 8 equal hours on Dec 7)', () => {
    const fixed = series(fixNbmSnow(capture.snoqualmie, NOT_BEFORE));
    const len = lengths(capture.snoqualmie);
    expect(fixed.slice(0, 24)).toEqual(series(capture.snoqualmie).slice(0, 24));
    expect(len.indexOf(6)).toBeGreaterThanOrEqual(24);
    expect(len.slice(42)).toEqual(fill(len.length - 42, 6)); // every block from Dec 8 18:00 on
  });

  it('stops at the first block that varies (Mt Baker: hourly to Dec 8 11:00)', () => {
    const len = lengths(capture.baker);
    expect(len.slice(0, 36).every((l) => l === 1)).toBe(true);
    expect(len.slice(36).every((l) => l === 6)).toBe(true);
  });

  it('spreads the repeated tail where the hourly part ends inside a block (live 02Z run, 2026-12-08)', () => {
    for (const l of [capture.bakerSeam, capture.washingtonSeam]) {
      const t = l.hourly.time;
      const len = lengths(l, 0, '2026-12-09T04:00');
      const at = (label: string) => len[t.indexOf(label)];
      expect([at('2026-12-09T13:00'), at('2026-12-09T14:00')]).toEqual([1, 1]); // last hourly values
      expect([at('2026-12-09T15:00'), at('2026-12-09T18:00')]).toEqual([4, 4]); // the 4-hour tail of 13-18Z
      expect([at('2026-12-09T19:00'), at('2026-12-10T00:00'), at('2026-12-11T23:00')]).toEqual([6, 6, 6]);
      expect(len.slice(0, t.indexOf('2026-12-09T15:00')).every((l) => l === 1)).toBe(true);
    }
    const fixed = series(fixNbmSnow(capture.bakerSeam, '2026-12-09T04:00'));
    expect(fixed[capture.bakerSeam.hourly.time.indexOf('2026-12-09T16:00')]).toBe(0.131); // 0.524 / 4
  });

  it('keeps the last two real hours when the hourly part ends on a block boundary and they happen to match', () => {
    const time = [...hours('2026-12-10'), ...hours('2026-12-11')];
    const snow = [...Array.from({ length: 40 }, (_, i) => (i % 5) / 100), 0.02, 0.02, ...fill(6, 0.3)];
    const precip = [...varyingPrecip(40), 0.002, 0.002, ...fill(6, 0.01)]; // hourly to 17:00 MST = 00Z
    const len = lengths(loc(time, snow, precip), MST, '2026-12-10T00:00');
    expect(len.slice(0, 42).every((l) => l === 1)).toBe(true);
    expect(len.slice(42)).toEqual(fill(6, 6));
  });

  it('skips a block with a missing hour and keeps dividing the blocks before it', () => {
    const time = hours('2026-12-12');
    const snow = [...varyingPrecip(6), ...fill(6, 0.3), 0.6, null, 0.6, 0.6, 0.6, 0.6, ...fill(6, 0.12)];
    const precip = [...varyingPrecip(6), ...fill(18, 0.01)];
    const mid = lengths(loc(time, snow, precip), MST, '2026-12-12T00:00');
    expect(mid).toEqual([...fill(6, 1), ...fill(6, 6), ...fill(6, 1), ...fill(6, 6)]);
    const tail = [...snow.slice(0, 12), ...fill(6, 0.6), ...fill(6, null)]; // the forecast's last hours missing
    const len = lengths(loc(time, tail, precip), MST, '2026-12-12T00:00');
    expect(len).toEqual([...fill(6, 1), ...fill(6, 6), ...fill(6, 6), ...fill(6, 1)]);
  });

  it('divides 3-hour blocks by 3 and changes nothing without a repeat or without precipitation', () => {
    const time = hours('2026-12-12');
    const snow = [...fill(12, 0), 0.3, 0.3, 0.3, 0.6, 0.6, 0.6, ...fill(6, 0.12)]; // 12-14, 15-17 MST
    const precip = [...varyingPrecip(12), 0.01, 0.01, 0.01, 0.02, 0.02, 0.02, ...fill(6, 0.01)];
    const fixed = series(fixNbmSnow(loc(time, snow, precip), '2026-12-12T00:00'));
    expect(fixed.slice(12, 24)).toEqual([0.1, 0.1, 0.1, 0.2, 0.2, 0.2, ...fill(6, 0.02)]);
    const varying = loc(time, [...fill(23, 0), 0.2], varyingPrecip(24));
    expect(fixNbmSnow(varying, '2026-12-12T00:00')).toBe(varying);
    const noPrecip = { ...varying, hourly: { time, [KEY]: snow } };
    expect(fixNbmSnow(noPrecip, '2026-12-12T00:00')).toBe(noPrecip);
  });
});
