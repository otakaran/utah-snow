// NBM snowfall block repair (review weather#01). Open-Meteo serves NBM hourly for its first 36 h (run + 36 h), then
// repeats each 6-hour total (some archived runs: 3-hour) in every hour of its UTC-aligned block, so a plain hourly
// sum reads up to 6x high. Scanning back from the end, every block whose snow AND precipitation are each constant
// is divided by its length; a block with a missing value is skipped; the scan stops at the first block that varies
// (after splitting off its repeated tail when the hourly part ends inside it) or that starts before `notBefore`.
// Then the daily sums of the touched dates are rebuilt from the corrected hours. Pure; run once per fresh payload
// (dividing twice would halve again), never on the cached copy.
import type { OmLocation, OmSeries } from '../open-meteo.ts';

const HOURLY = 'snowfall_ncep_nbm_conus';
const DAILY = 'snowfall_sum_ncep_nbm_conus';
const PRECIP = 'precipitation_ncep_nbm_conus';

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

/** Shortest seam tail taken as repeated: 2 equal real hours on both series happen; 3 did not in any capture. */
const MIN_TAIL = 3;

/**
 * The seam block, where the hourly part ends inside a block (a 02Z run: hourly to 14Z, then 15-18Z repeat one
 * value, live 2026-12-08): the tail of MIN_TAIL+ hours constant in snow and precipitation. Its start index, or -1.
 */
function seamTail(repeated: (r: [number, number]) => boolean, b: [number, number]): number {
  let a = b[1];
  while (a > b[0] && repeated([a - 1, b[1]])) a--;
  return b[1] - a + 1 >= MIN_TAIL ? a : -1;
}

const hasNull = (v: readonly (number | null)[], [a, b]: [number, number]): boolean =>
  v.slice(a, b + 1).some((x) => typeof x !== 'number');

/**
 * Per hour, the length of the repeated block it belongs to (6 or 3, or the seam tail's hours), or 1 for a real
 * hourly value. A block is repeated only when NBM's precipitation is constant over it too: Open-Meteo spreads a
 * step's precipitation evenly, while real hourly runs of equal snow (six 0.02″ hours at Alta) carry varying
 * precipitation. A block with a missing value is left as is and the scan goes on. `notBefore` is a local label
 * ('YYYY-MM-DDTHH:MM'): no block starting earlier is touched. The scan ends at the seam.
 */
export function nbmBlockLengths(
  time: readonly string[],
  snow: readonly (number | null)[],
  offsetS: number,
  notBefore: string,
  precip: readonly (number | null)[],
): number[] {
  const out = snow.map(() => 1);
  const repeated = (r: [number, number]): boolean => constant(snow, r) && constant(precip, r);
  const six = blocks(time, offsetS, 6, 0, snow.length - 1);
  for (let k = six.length - 1; k >= 0; k--) {
    const b = six[k] as [number, number];
    if ((time[b[0]] ?? '') < notBefore) break;
    if (hasNull(snow, b) || hasNull(precip, b)) continue;
    if (repeated(b)) {
      for (let i = b[0]; i <= b[1]; i++) out[i] = 6;
      continue;
    }
    const halves = blocks(time, offsetS, 3, b[0], b[1]);
    if (halves.every(repeated)) {
      for (let i = b[0]; i <= b[1]; i++) out[i] = 3;
      continue;
    }
    const tail = seamTail(repeated, b);
    for (let i = tail; tail >= 0 && i <= b[1]; i++) out[i] = b[1] - tail + 1;
    break;
  }
  return out;
}

/** The location with NBM's repeated block totals spread back to per-hour values and its daily sums rebuilt. */
export function fixNbmSnow(loc: OmLocation, notBefore: string): OmLocation {
  const time = loc.hourly.time;
  const values = loc.hourly[HOURLY];
  const p = loc.hourly[PRECIP];
  if (!Array.isArray(values) || !Array.isArray(p)) return loc; // no precipitation: no way to tell a repeat
  const snow = values as (number | null)[];
  const len = nbmBlockLengths(time, snow, loc.utc_offset_seconds, notBefore, p as (number | null)[]);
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
