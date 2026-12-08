// Overnight inches per resort as the card and the ridge chart show them (imperial; convert at render).
// The resort report wins; without one, the pick's own fresh-snow input (SNOTEL or NWS) fills in, for an excluded
// resort too. A tomorrow result shows tonight's NWS forecast (undiscounted) instead.
import { RESORT_IDS } from '../../../../config/resorts.ts';
import { summitForecast } from '../../../shared/pick/fresh.ts';
import { reportIsToday } from '../../../shared/season.ts';
import type { PickResult, ResortId, Snapshot } from '../../../shared/types.ts';

/** Today's resort report overnight inches; null while pre-season, before today's report (rechecked against the
 * clock, so a pre-midnight row never counts after midnight), or missing. */
export function overnightOf(snap: Snapshot | null, id: ResortId, now: number): number | null {
  const data = snap?.resorts?.[id]?.data;
  if (!data || data.season === 'preseason' || data.snow?.reportIsToday === false) return null;
  if (data.snow?.reportAt && !reportIsToday(data.snow.reportAt, now)) return null;
  const v = data.snow?.overnightIn;
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

const NOTE = { report: '', snotel: 'SNOTEL', forecast: 'forecast', none: '' } as const;

export interface Overnight {
  inches: number | null;
  note: string;
}

/** The overnight number for one resort, with a short source note when it is not the resort report. */
export function overnightFor(snap: Snapshot | null, r: PickResult | null, id: ResortId | null, now: number): Overnight {
  if (!id) return { inches: null, note: '' };
  if (r?.mode === 'tomorrow') {
    const tonight = snap ? summitForecast(snap, id)?.tonightSnowIn : null;
    return typeof tonight === 'number' ? { inches: tonight, note: 'forecast' } : { inches: null, note: '' };
  }
  const report = overnightOf(snap, id, now);
  if (report !== null) return { inches: report, note: '' };
  const f = (r?.ranked.find((x) => x.resort === id) ?? r?.excluded.find((x) => x.resort === id))?.fresh;
  return f && f.source !== 'none' ? { inches: f.overnightIn, note: NOTE[f.source] } : { inches: null, note: '' };
}

/** The pick's overnight number. */
export const pickOvernight = (snap: Snapshot | null, r: PickResult, now: number): Overnight =>
  overnightFor(snap, r, r.pick, now);

/** All six resorts in canonical order (the ridge chart). */
export function overnightAll(
  snap: Snapshot | null,
  r: PickResult | null,
  now: number,
): { id: ResortId; inches: number | null }[] {
  return RESORT_IDS.map((id) => ({ id, inches: overnightFor(snap, r, id, now).inches }));
}

/** What the pick's own report says beyond the night: the last 7 days' snow and the base depth, where it has them
 * (an open resort; a pre-season one has no report). Imperial; convert at render. */
export function snowContext(snap: Snapshot | null, id: ResortId | null): { label: string; inches: number }[] {
  const data = id ? snap?.resorts?.[id]?.data : null;
  if (!data?.snow || data.season === 'preseason') return [];
  const rows = [
    { label: '7 days', inches: data.snow.new7dIn },
    { label: 'Base', inches: data.snow.baseDepthIn },
  ];
  return rows.filter((r): r is { label: string; inches: number } => typeof r.inches === 'number' && r.inches > 0);
}
