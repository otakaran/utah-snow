// Pure view helpers for the resort page (spec §8.7): lift grouping, C.8 lift hours, days left, the drive line,
// and the live lot and staff-banner lines (the snow-level word is conditions/forecast-rows.ts `levelStatus`).
// No Date/Intl.
import { CAP_GROUPS } from '../../../../config/ikon.ts';
import { type LiftHours, type LiftWindow, RESORTS } from '../../../../config/resorts.ts';
import { type CapDay, crewRemaining, group, remaining } from '../../../shared/caps.ts';
import { usable } from '../../../shared/freshness.ts';
import type { DriveMatrix } from '../../../shared/geo.ts';
import type { ParkingDay } from '../../../shared/parking.ts';
import { formatLocalDate, hm12, localDate, localHM } from '../../../shared/time.ts';
import type {
  Block,
  LiftStatus,
  PointForecast,
  ResortId,
  ResortSnapshot,
  SnotelSeries,
} from '../../../shared/types.ts';
import { fmt, type Units } from '../../../shared/units.ts';

/** A resort row with every section the page reads, else null (a seeded or legacy row may be `{}`). */
export function resortData(data: ResortSnapshot | null | undefined): ResortSnapshot | null {
  const d = data as Partial<ResortSnapshot> | null | undefined;
  return d?.snow && d.weather && d.lifts && d.trails ? (d as ResortSnapshot) : null;
}

/** A point forecast with its days, else null. */
export const forecastData = (f: PointForecast | null | undefined): PointForecast | null =>
  Array.isArray(f?.days) ? (f as PointForecast) : null;

/**
 * Lifts grouped by `area` in feed order (no area: 'Lifts'). When every area holds a single lift (feeds that use the
 * lift name as its area), the list stays flat under 'Lifts'.
 */
export function groupByArea(list: readonly LiftStatus[]): { area: string; lifts: LiftStatus[] }[] {
  const groups = new Map<string, LiftStatus[]>();
  for (const l of list) {
    const key = l.area?.trim() || 'Lifts';
    const g = groups.get(key);
    if (g) g.push(l);
    else groups.set(key, [l]);
  }
  if (groups.size > 1 && groups.size === list.length) return [{ area: 'Lifts', lifts: [...list] }];
  return [...groups].map(([area, lifts]) => ({ area, lifts }));
}

/** '9:15 AM–4:30 PM', 'until 12:00 PM' or 'from 9:00 AM' with one end; '' when both ends are missing. */
export function span12(open: string | null | undefined, close: string | null | undefined): string {
  if (open && close) return `${hm12(open)}–${hm12(close)}`;
  if (close) return `until ${hm12(close)}`;
  return open ? `from ${hm12(open)}` : '';
}

export interface HoursLine {
  label: string;
  hours: string;
  note?: string;
}

const liftNames = (w: LiftWindow): string => (w.lifts === 'all' ? 'All lifts' : w.lifts.join(', '));
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** The weekdays night riding runs, as one span ('Fri–Sun', 'Wed–Mon'); '' when nightly; a list if not a span. */
function nightDays(off: readonly number[]): string {
  const on = [0, 1, 2, 3, 4, 5, 6].filter((d) => !off.includes(d));
  if (on.length === 7 || on.length === 0) return '';
  const start = on.find((d) => !on.includes((d + 6) % 7)) ?? 0;
  const span = on.every((_, i) => on.includes((start + i) % 7));
  return span ? `${WEEKDAY[start]}–${WEEKDAY[(start + on.length - 1) % 7]}` : on.map((d) => WEEKDAY[d]).join(', ');
}

/** Appendix C.8 hours as display lines: day windows, early season, night riding with its exceptions. */
export function hoursLines(id: ResortId): HoursLine[] {
  const h: LiftHours = RESORTS[id].liftHours;
  const out: HoursLine[] = h.day.map((w) => ({ label: liftNames(w), hours: span12(w.open, w.close) }));
  if (h.early) out.push({ label: `Early season: ${liftNames(h.early)}`, hours: span12(h.early.open, h.early.close) });
  if (h.night) {
    const dates = h.night.noDates.map((d) => formatLocalDate(d, 'md'));
    const note = [nightDays(h.night.noWeekdays), dates.length ? `not ${dates.join(', ')}` : ''].filter(Boolean);
    out.push({
      label: `Night: ${liftNames(h.night)}`,
      hours: span12(h.night.open, h.night.close),
      note: note.join('; '),
    });
  }
  return out;
}

export const hoursSource = (id: ResortId): string => (RESORTS[id].liftHours as LiftHours).source;

export interface DriveInfo {
  min: number;
  mi: number | null; // exact drives only (a preset row or /api/drive)
  via: string | null;
  warning: string | null; // /api/drive: the route crosses Guardsman Pass
  from: string;
  approx: boolean; // custom base without an /api/drive result for this resort: the nearest preset's row (C.6)
  delayMin: number | null; // live sign delay over its baseline (C.10); null = no sign or no usable reading
}

/** The head's drive line from the pick card's drive matrix and live delays for the active base. */
export function driveInfo(
  base: { label: string },
  id: ResortId,
  matrix: Pick<DriveMatrix, 'min' | 'exact'>,
  live: number | null | undefined,
): DriveInfo {
  const exact = matrix.exact[id];
  return {
    min: matrix.min[id],
    mi: exact?.mi ?? null,
    via: exact?.via ?? null,
    warning: exact?.warning ?? null,
    from: base.label,
    approx: !exact,
    delayMin: live ?? null,
  };
}

/** '7 / 12'; '—' when the open count is unknown. */
export function ofTotal(open: number | null | undefined, total: number | null | undefined): string {
  if (open === null || open === undefined) return '—';
  return total ? `${open} / ${total}` : String(open);
}

export interface DaysLeft {
  group: string; // 'Alta/Snowbird'
  cap: number | null; // null = unlimited
  me: number | null; // null = "I am" unset
  crew: number | null; // fewest left across the crew; null = no crew yet
}

/** Ikon days left in the resort's cap group for "me" and the crew minimum (spec §8.7 head, §9.2). */
export function daysLeft(id: ResortId, days: readonly CapDay[], crew: readonly string[], me: string | null): DaysLeft {
  const g = group(id);
  const def = CAP_GROUPS[g];
  if (def.cap === null) return { group: def.label, cap: null, me: null, crew: null };
  return {
    group: def.label,
    cap: def.cap,
    me: me ? remaining(days, me, g) : null,
    crew: crew.length > 0 ? crewRemaining(days, crew, g) : null,
  };
}

/** The resorts whose live lot state reads true: Alta's parking-status and Brighton's Main Lot. Snowbird's and
 * Snowbasin's gauges wait for a daytime check (review parking#00). */
const LIVE_LOTS: readonly ResortId[] = ['alta', 'brighton'];

/** A row usable now and fetched today at 06:00 or later: lot states and staff banners carry over from yesterday. */
export function liveToday(block: Block<unknown> | undefined, nowMs: number): boolean {
  const ok = block?.meta.okAt;
  if (!block || !ok || !usable(block.meta, nowMs)) return false;
  return localDate(ok) === localDate(nowMs) && localHM(ok) >= '06:00';
}

/** 'Lot full' / 'Lot filling' from the resort's own feed this morning, else null. */
export function liveParkingLine(id: ResortId, block: Block<ResortSnapshot> | undefined, nowMs: number): string | null {
  const state = block?.data?.parking?.state;
  if (!LIVE_LOTS.includes(id) || !liveToday(block, nowMs)) return null;
  return state === 'full' ? 'Lot full' : state === 'filling' ? 'Lot filling' : null;
}

/** The resort's staff banners as one line, under the same gate; null when none. */
export function alertsLine(block: Block<ResortSnapshot> | undefined, nowMs: number): string | null {
  const alerts = block?.data?.alerts;
  if (!Array.isArray(alerts) || alerts.length === 0 || !liveToday(block, nowMs)) return null;
  return alerts.join(' · ');
}

/** The head's drive line after the minutes: '· 13.3 mi from Cottonwood Heights via …' ('21 km' in metric). */
export function driveFrom(d: Pick<DriveInfo, 'mi' | 'from' | 'via'>, units: Units): string {
  const dist = d.mi !== null ? `· ${fmt('distance', d.mi, units).text} ` : '';
  return `${dist}from ${d.from}${d.via ? ` via ${d.via}` : ''}`;
}

/** Link text for a parking day's booking URL. */
export function bookLabel(p: ParkingDay): string {
  if (p.liftReservation) return 'Ikon reservation';
  if (p.required) return 'Book';
  return p.resort === 'snowbird' ? 'Paid lots' : 'Reservations';
}

/** The snow report's snowpack: 'SWE 8.1 in · 131 % of median' ('206 mm' in metric); null without a SWE reading. */
export function snowpackText(s: SnotelSeries | null | undefined, units: Units): string | null {
  if (typeof s?.sweIn !== 'number') return null;
  const swe = units === 'metric' ? fmt('precip', s.sweIn, units).text : `${s.sweIn.toFixed(1)} in`;
  return typeof s.pctMedian === 'number' ? `SWE ${swe} · ${s.pctMedian} % of median` : `SWE ${swe}`;
}
