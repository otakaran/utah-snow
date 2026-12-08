// Fresh snow per resort (spec §10.2 step 2): today's resort report, else SNOTEL depth gain since 16:00, else the
// discounted NWS overnight forecast. Tomorrow mode uses tonight's forecast only. Raw inches; weights in effOf.
// Day-scoped inputs must belong to today's Denver date: a stored reportIsToday is rechecked against the clock, and a
// forecast row's day windows are dated by `overnight.to` (the parse day's 08:00), so nothing carries past midnight.
import { RESORTS, SNOTEL } from '../../../config/resorts.ts';
import { STRATEGY } from '../../../config/strategy.ts';
import { usable } from '../freshness.ts';
import { reportIsToday } from '../season.ts';
import { addDays, formatClock, formatClockRel, localDate } from '../time.ts';
import type { PickFresh, PointForecast, ResortId, Snapshot } from '../types.ts';

export type RunMode = 'today' | 'tomorrow' | 'preview';

const NONE: PickFresh = { overnightIn: 0, extraIn: 0, dayIn: 0, source: 'none', label: 'no data' };

/** The resort's summit point forecast, if the snapshot has a complete one ('{}' placeholder rows count as none). */
export function summitForecast(snap: Snapshot, r: ResortId): PointForecast | null {
  const fc = snap.forecast[`${r}:summit`]?.data;
  return fc && typeof fc.overnight === 'object' && fc.overnight !== null ? fc : null;
}

/**
 * How a forecast row's day windows sit against today: 'today' (parsed today, or undated: trusted), 'yesterday'
 * (parsed before midnight: its 'tonight' is this night, its 'tomorrow' is today) or 'old'.
 */
export function windowsDay(fc: Pick<PointForecast, 'overnight'>, nowMs: number): 'today' | 'yesterday' | 'old' {
  const date = fc.overnight?.to ? localDate(fc.overnight.to) : '';
  const today = localDate(nowMs);
  if (!date || date === today) return 'today';
  return date === addDays(today, -1) ? 'yesterday' : 'old';
}

/** 'NWS forecast issued 5:46 PM': the grid's update time; `night` keeps the overnight window's own issue time. */
function forecastLabel(fc: PointForecast, nowMs: number, night = false): string {
  const at = formatClockRel((night && fc.overnight.issuedAt) || fc.updateTime, nowMs);
  return at ? `NWS forecast issued ${at}` : 'NWS forecast';
}

/** Report numbers when the resort row is usable and today's report has an overnight figure. */
function fromReport(snap: Snapshot, r: ResortId, nowMs: number, dayIn: number): PickFresh | null {
  const block = snap.resorts[r];
  const s = block?.data?.snow;
  if (!block || !s || !usable(block.meta, nowMs) || !s.reportIsToday || s.overnightIn == null) return null;
  if (s.reportAt && !reportIsToday(s.reportAt, nowMs)) return null; // stored before midnight
  let o = s.overnightIn;
  let basis: PickFresh['basis'];
  if (r === 'deer-valley' && s.summit?.overnightIn != null) {
    o = (o + s.summit.overnightIn) / 2;
    if (o !== s.overnightIn) basis = 'avg';
  }
  if (r === 'snowbird' && (s.new24hIn ?? 0) > o) {
    o = s.new24hIn ?? o;
    basis = '24h';
  }
  const extraIn = Math.max(0, (s.new24hIn ?? o) - o);
  const at = s.reportAt ? formatClock(s.reportAt) : '';
  const label = at ? `resort report ${at}` : 'resort report';
  return { overnightIn: o, extraIn, dayIn, source: 'report', label, ...(basis ? { basis } : {}) };
}

/** SNOTEL depth gain since 16:00 at the resort's primary station (no Snowbasin: its stations are distant proxies). */
function fromSnotel(snap: Snapshot, r: ResortId, nowMs: number, dayIn: number): PickFresh | null {
  if (r === 'snowbasin' || !snap.snotel || !usable(snap.snotel.meta, nowMs)) return null;
  const triplet = RESORTS[r].snotel.primary;
  const gain = snap.snotel.data?.[triplet]?.snwdSince16In;
  if (gain == null) return null;
  return {
    overnightIn: Math.max(0, gain),
    extraIn: 0,
    dayIn,
    source: 'snotel',
    label: `SNOTEL ${SNOTEL[triplet].name}`,
  };
}

export function fresh(snap: Snapshot, r: ResortId, mode: RunMode, nowMs: number): PickFresh {
  const fc = summitForecast(snap, r);
  const day = fc ? windowsDay(fc, nowMs) : 'old';
  if (mode === 'tomorrow') {
    if (!fc || day !== 'today') return NONE;
    const o = STRATEGY.forecastDiscount * fc.tonightSnowIn;
    const label = forecastLabel(fc, nowMs);
    const dayIn = fc.tomorrowDaytimeSnowIn;
    return { overnightIn: o, extraIn: 0, dayIn, source: 'forecast', label, forecastIn: fc.tonightSnowIn };
  }
  // A row parsed before midnight: its 'tomorrow' window is today.
  const dayIn = !fc ? 0 : day === 'today' ? fc.todayDaytimeSnowIn : day === 'yesterday' ? fc.tomorrowDaytimeSnowIn : 0;
  const known = fromReport(snap, r, nowMs, dayIn) ?? fromSnotel(snap, r, nowMs, dayIn);
  if (known) return known;
  if (!fc || day === 'old') return NONE;
  const night = day === 'today' ? fc.overnight.snowIn : fc.tonightSnowIn;
  const label = forecastLabel(fc, nowMs, day === 'today');
  const o = STRATEGY.forecastDiscount * night;
  return { overnightIn: o, extraIn: 0, dayIn, source: 'forecast', label, forecastIn: night };
}

/** eff = overnight + 0.5 x rest of the 24 h + 0.5 x daytime forecast (raw inches, compared with thresholds). */
export const effOf = (f: PickFresh): number =>
  f.overnightIn + STRATEGY.extra24Weight * f.extraIn + STRATEGY.daytimeWeight * f.dayIn;
