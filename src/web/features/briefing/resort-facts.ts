// Pure display facts for a ResortCard (spec §8.2): days left, lifts/trails, wind, drive, the parking chip and the
// pre-season line. Inputs are tolerant: a resort row may be `{}` or partial (seed data, a parser mid-season).
import { CAP_GROUPS } from '../../../../config/ikon.ts';
import { RESORTS } from '../../../../config/resorts.ts';
import type { CapDay } from '../../../shared/caps.ts';
import { crewRemaining, group, remaining } from '../../../shared/caps.ts';
import type { ParkingDay } from '../../../shared/parking.ts';
import { openingText } from '../../../shared/season.ts';
import { formatLocalDate } from '../../../shared/time.ts';
import type { ResortId, ResortSnapshot } from '../../../shared/types.ts';
import { fmt, type Units } from '../../../shared/units.ts';

const DASH = '—';

/** 'Pre-season – projected open Nov 27', '… not open yet (was projected Nov 20)' or '… opening date TBA'. */
export const preseasonLine = (id: ResortId, today: string): string =>
  `Pre-season – ${openingText(RESORTS[id].projectedOpen, today)}`;

/** '8/11 (+2 hold)'; '—' without a lift list. */
export function liftsText(l: Partial<ResortSnapshot['lifts']> | undefined): string {
  if (!l || typeof l.open !== 'number' || !l.total) return DASH;
  return `${l.open}/${l.total}${l.hold ? ` (+${l.hold} hold)` : ''}`;
}

/** '98/119'; '—' when either side is unknown. */
export function trailsText(t: Partial<ResortSnapshot['trails']> | undefined): string {
  return typeof t?.open === 'number' && t.total ? `${t.open}/${t.total}` : DASH;
}

/** 'WNW 22 mph, gust 41' in the chosen units; 'gust 4 mph' with a gust alone (Snowbasin's OGP); '—' with neither. */
export function windText(w: Partial<ResortSnapshot['weather']> | undefined, units: Units): string {
  const speed = fmt('wind', w?.summitWindMph, units);
  const gust = fmt('wind', w?.summitGustMph, units);
  if (speed.text === DASH) return gust.text === DASH ? DASH : `gust ${gust.text}`;
  return `${w?.windDir ? `${w.windDir} ` : ''}${speed.text}${gust.text === DASH ? '' : `, gust ${gust.value}`}`;
}

/**
 * The card's parking chip: this morning's live lot state ('P · Lot full'), else the reservation for the day the
 * card covers: 'P · Parking reservation' today, 'P · Reservation Sun, Dec 27' for another day (the preview, or
 * tomorrow). Null when nothing applies.
 */
export function parkingTag(park: ParkingDay | null, today: string, live: string | null): string | null {
  if (live && park?.date === today) return `P · ${live}`;
  if (!park?.required) return null;
  return park.date === today ? 'P · Parking reservation' : `P · Reservation ${formatLocalDate(park.date, 'short')}`;
}

/** The summit-wind label's source tag: ' · NWS BRW' (the wind came from that station), ' · gust NWS HDP' (only the
 * gust did: Alta's own sustained wind beside Hidden Peak's gust), '' when the resort reported both. */
export const windTag = (wx: { windFrom: string | null; gustOnly: boolean }): string =>
  wx.windFrom ? ` · ${wx.gustOnly ? 'gust ' : ''}NWS ${wx.windFrom}` : '';

/** '26 min (+8 live)', '≈ 26 min' for a custom base's nearest-preset row. */
export function driveText(min: number | undefined, live: number | undefined, approx: boolean): string {
  if (min === undefined) return DASH;
  return `${approx ? '≈ ' : ''}${min} min${live ? ` (+${live} live)` : ''}`;
}

/** One number-first part of the days-left line: { n: 4, label: 'crew min' }; n null for 'Unlimited'. */
export interface DaysPart {
  n: number | null;
  label: string;
}

/** Days left, number first: [6 me, 4 crew min], [4 crew min], [Unlimited], or [7 each (no crew yet)]. */
export function daysLeft(
  id: ResortId,
  days: readonly CapDay[],
  crewIds: readonly string[],
  meId: string | null,
): DaysPart[] {
  const g = group(id);
  const cap = CAP_GROUPS[g].cap;
  if (cap === null) return [{ n: null, label: 'Unlimited' }];
  if (crewIds.length === 0 && !meId) return [{ n: cap, label: 'each (no crew yet)' }];
  const parts: DaysPart[] = [];
  if (meId) parts.push({ n: remaining(days, meId, g), label: 'me' });
  if (crewIds.length > 0) parts.push({ n: crewRemaining(days, crewIds, g), label: 'crew min' });
  return parts;
}
