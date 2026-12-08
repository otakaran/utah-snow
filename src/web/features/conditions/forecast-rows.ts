// Pure view logic for ForecastPanel (spec §8.2, §8.8): NWS base/summit rows -> per-resort snow ranges
// (today 08-16, tonight 16-08, tomorrow 08-16; a row parsed on another day shows dashes) plus the Open-Meteo model
// spread, and the NWS day helpers the resort and weather pages share (`levelStatus` is their Snow / Mix / Rain
// word). Values arrive imperial and are formatted with src/shared/units.ts only.
import { RESORTS } from '../../../../config/resorts.ts';
import { addDays, localDate, localHM, type When } from '../../../shared/time.ts';
import type { NwsDay, PointForecast, ResortId } from '../../../shared/types.ts';
import { fmt, type Kind, type Units } from '../../../shared/units.ts';
import type { OmSeries } from '../../data/open-meteo.ts';
import type { StatusWord } from '../../ui/status.ts';

const DASH = '—';
const finite = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v);

/**
 * Min–max of the values in display units ('1.1–2.9″', '3–7 cm'); one value when both ends print the same.
 * Snow drops a trailing '.0' so forecast ranges read like NWS ranges ('0–1″', not '0.0–1.0″'). Below zero the
 * ends take a true minus and join with ' to ' ('−11 to −7°C', never '-11–-7°C').
 * `bare` leaves the unit off (table cells, where the unit sits in a note).
 */
export function range(kind: Kind, values: readonly (number | null | undefined)[], units: Units, bare = false): string {
  const ok = values.filter(finite);
  if (ok.length === 0) return DASH;
  const trim = (v: string) => (kind === 'snow' ? v.replace(/\.0$/, '') : v).replace(/^-/, '\u2212');
  const lo = trim(fmt(kind, Math.min(...ok), units).value);
  const hi = fmt(kind, Math.max(...ok), units);
  const hiText = `${trim(hi.value)}${bare ? '' : hi.text.slice(hi.value.length)}`;
  if (lo === trim(hi.value)) return hiText;
  return lo.startsWith('\u2212') || hiText.startsWith('\u2212') ? `${lo} to ${hiText}` : `${lo}–${hiText}`;
}

/** A grid row, or null for a missing or placeholder payload (the e2e seed stores '{}'). */
export const gridRow = (pf: PointForecast | null | undefined): PointForecast | null =>
  pf && Array.isArray(pf.days) ? pf : null;

export const dayOf = (pf: PointForecast | null | undefined, date: string): NwsDay | undefined =>
  gridRow(pf)?.days.find((d) => d.date === date);

/** Sustained wind and gust of a day as bare numbers in the chosen units; null where NWS has none. */
export function windParts(day: NwsDay | undefined, units: Units): { wind: string | null; gust: string | null } {
  return {
    wind: finite(day?.windMaxMph) ? fmt('wind', day.windMaxMph, units).value : null,
    gust: finite(day?.gustMaxMph) ? fmt('wind', day.gustMaxMph, units).value : null,
  };
}

/**
 * Sustained wind and gust for a table cell as '13 g25' (unit in the column header); '—' when neither is known.
 * The g is lowercase: a capital G beside tabular digits reads as a 6 ('13 G25' as '13 625').
 */
export function windText(day: NwsDay | undefined, units: Units): string {
  const { wind, gust } = windParts(day, units);
  if (gust === null) return wind ?? DASH;
  return wind === null ? `g${gust}` : `${wind} g${gust}`;
}

/** Per-model sums of `snowfall_sum` over `dates`, then min–max across models (models missing a day drop out). */
export function modelSpread(
  daily: OmSeries | null | undefined,
  dates: readonly string[],
): { min: number; max: number; n: number } | null {
  if (!daily) return null;
  const idx = dates.map((d) => daily.time.indexOf(d));
  if (idx.some((i) => i < 0)) return null;
  const totals: number[] = [];
  for (const [key, arr] of Object.entries(daily)) {
    if (!key.startsWith('snowfall_sum_')) continue;
    const vals = idx.map((i) => (arr as unknown[])[i]);
    if (vals.every((v): v is number => typeof v === 'number' && Number.isFinite(v))) {
      totals.push(vals.reduce((a, b) => a + b, 0));
    }
  }
  return totals.length ? { min: Math.min(...totals), max: Math.max(...totals), n: totals.length } : null;
}

/** The forecast table's snow columns: today 08-16, tonight 16-08, tomorrow 08-16. */
export const SLOTS = ['today', 'tonight', 'tomorrow'] as const;
export type Slot = (typeof SLOTS)[number];

/** From 16:00 to midnight today's 8 AM–4 PM window has passed (review weather#09). */
export const todayPast = (now: When): boolean => localHM(now) >= '16:00';

/** The columns to show now: from 16:00 the table leads with Tonight. */
export const slotsNow = (now: When): readonly Slot[] => (todayPast(now) ? SLOTS.slice(1) : SLOTS);

export interface ForecastRow extends Record<Slot, string> {
  id: ResortId;
  name: string;
  models: string;
}

type Windows = Record<Slot, number | undefined>;

/**
 * A grid row's three day windows as they fall on `today`. They are computed at parse time and end at the parse day's
 * 08:00 (`overnight.to`): a row parsed before midnight (until the next parse, up to an hour) still holds yesterday's
 * windows, so they shift: its 'tomorrow' is today's daytime, and only what has passed or is not in it drops.
 * Undated rows are trusted; older rows show nothing.
 */
function windowsOn(pf: PointForecast | null, today: string, yesterday: string): Windows {
  const to = pf?.overnight?.to ? localDate(pf.overnight.to) : '';
  if (pf && (!to || to === today)) {
    return { today: pf.todayDaytimeSnowIn, tonight: pf.tonightSnowIn, tomorrow: pf.tomorrowDaytimeSnowIn };
  }
  const shifted = pf && to === yesterday;
  return { today: shifted ? pf.tomorrowDaytimeSnowIn : undefined, tonight: undefined, tomorrow: undefined };
}

/**
 * One table row from the resort's base and summit grid rows; `om` is its Open-Meteo daily block, summed over
 * `dates.models` (default today and tomorrow; tomorrow only once today's window has passed).
 */
export function forecastRow(
  id: ResortId,
  baseRow: PointForecast | null | undefined,
  summitRow: PointForecast | null | undefined,
  dates: { today: string; tomorrow: string; models?: readonly string[] },
  units: Units,
  om?: OmSeries | null,
): ForecastRow {
  const yesterday = dates.today ? addDays(dates.today, -1) : '';
  const base = windowsOn(gridRow(baseRow), dates.today, yesterday);
  const summit = windowsOn(gridRow(summitRow), dates.today, yesterday);
  const spread = modelSpread(om, dates.models ?? [dates.today, dates.tomorrow]);
  const cell = (s: Slot) => range('snow', [base[s], summit[s]], units, true);
  return {
    id,
    name: RESORTS[id].name,
    today: cell('today'),
    tonight: cell('tonight'),
    tomorrow: cell('tomorrow'),
    models: spread ? range('snow', [spread.min, spread.max], units, true) : DASH,
  };
}

/** Snow level against the point's true elevation on a day with precipitation: Snow / Mix / Rain, else null. */
export function levelStatus(d: NwsDay, elevFt: number): StatusWord | null {
  if (!(d.qpfIn > 0) || d.snowLevelMaxFt === null) return null;
  if (d.snowLevelMaxFt <= elevFt) return { tone: 'ok', word: 'Snow' };
  if ((d.snowLevelMinFt ?? d.snowLevelMaxFt) > elevFt) return { tone: 'bad', word: 'Rain' };
  return { tone: 'warn', word: 'Mix' };
}

/** AFD KEY MESSAGES as bullets: '- ' starts a bullet, other lines continue the previous one. */
export function afdBullets(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const raw of (text ?? '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const m = /^[-*•]\s+(.*)$/.exec(line);
    if (m || out.length === 0) out.push(m?.[1] ?? line);
    else out[out.length - 1] = `${out[out.length - 1]} ${line}`;
  }
  return out;
}
