// NBM snowfall block repair (review weather#01). Open-Meteo serves NBM hourly for its first 36 h (run + 36 h), then
// repeats each 6-hour total (some archived runs: 3-hour) in every hour of its UTC-aligned block, so a plain hourly
// sum reads up to 6x high. Scanning back from the end, every block whose values are all equal is divided by its
// length; the scan stops at the first block that varies or that starts before `notBefore`. Then the daily sums of
// the touched dates are rebuilt from the corrected hours. Pure; run once per fresh payload (dividing twice would
// halve again), never on the cached copy.
import type { OmLocation, OmSeries } from '../open-meteo.ts';

const HOURLY = 'snowfall_ncep_nbm_conus';
const DAILY = 'snowfall_sum_ncep_nbm_conus';

const round = (v: number, places: number): number => Math.round(v * 10 ** places) / 10 ** places;

/** UTC hour of day of a local label ('2026-12-11T12:00') given the location's offset in seconds. */
function utcHour(label: string, offsetS: number): number {
  return (((Number(label.slice(11, 13)) - offsetS / 3600) % 24) + 24) % 24;
}

/** [start, end] index pairs of the UTC-aligned blocks of `len` hours (a block ends at a UTC hour divisible by len). */
function blocks(time: readonly string[], offsetS: number, len: number, from: number, to: number): [number, number][] {
  const out: [number, number][] = [];
  let start = from;
  for (let i = from; i <= to; i++) {
    if (utcHour(time[i] ?? '', offsetS) % len === 0 || i === to) {
      out.push([start, i]);
      start = i + 1;
    }
  }
  return out;
}

const constant = (v: readonly (number | null)[], [a, b]: [number, number]): boolean => {
  const first = v[a];
  if (typeof first !== 'number') return false;
  for (let i = a + 1; i <= b; i++) if (v[i] !== first) return false;
  return true;
};

/**
 * Per hour, the length of the repeated block it belongs to (6 or 3), or 1 for a real hourly value. `notBefore` is a
 * local label ('YYYY-MM-DDTHH:MM'): no block starting earlier is touched, so a run of equal hourly values inside
 * the hourly horizon stays as it is.
 */
export function nbmBlockLengths(
  time: readonly string[],
  values: readonly (number | null)[],
  offsetS: number,
  notBefore: string,
): number[] {
  const out = values.map(() => 1);
  const six = blocks(time, offsetS, 6, 0, values.length - 1);
  for (let k = six.length - 1; k >= 0; k--) {
    const b = six[k] as [number, number];
    if ((time[b[0]] ?? '') < notBefore) break;
    if (constant(values, b)) {
      for (let i = b[0]; i <= b[1]; i++) out[i] = 6;
      continue;
    }
    const halves = blocks(time, offsetS, 3, b[0], b[1]);
    if (!halves.every((h) => constant(values, h))) break;
    for (let i = b[0]; i <= b[1]; i++) out[i] = 3;
  }
  return out;
}

/** The location with NBM's repeated block totals spread back to per-hour values and its daily sums rebuilt. */
export function fixNbmSnow(loc: OmLocation, notBefore: string): OmLocation {
  const time = loc.hourly.time;
  const values = loc.hourly[HOURLY];
  if (!Array.isArray(values)) return loc;
  const snow = values as (number | null)[];
  const len = nbmBlockLengths(time, snow, loc.utc_offset_seconds, notBefore);
  if (len.every((l) => l === 1)) return loc;
  const fixed = snow.map((v, i) => (typeof v === 'number' && (len[i] ?? 1) > 1 ? round(v / (len[i] ?? 1), 4) : v));
  const touched = new Set(time.filter((_, i) => (len[i] ?? 1) > 1).map((t) => t.slice(0, 10)));
  const sums = new Map<string, number>();
  for (const [i, t] of time.entries()) {
    const v = fixed[i];
    if (typeof v === 'number') sums.set(t.slice(0, 10), (sums.get(t.slice(0, 10)) ?? 0) + v);
  }
  const daily: OmSeries = { ...loc.daily };
  const old = loc.daily[DAILY];
  if (Array.isArray(old)) {
    daily[DAILY] = loc.daily.time.map((d, i) => {
      const sum = sums.get(d);
      return touched.has(d) && sum !== undefined ? round(sum, 3) : ((old as (number | null)[])[i] ?? null);
    });
  }
  return { ...loc, hourly: { ...loc.hourly, [HOURLY]: fixed }, daily };
}
