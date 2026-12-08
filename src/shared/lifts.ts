// Lift-list text shared by the resort parsers (spec §5.5): stable lift ids and posted hours, plus the clock rules
// built on them: where a resort's lift day stands (liftDay), when a closed lift is news (C.8) and today's last
// chair (the briefing's evening switch). Pure.
import { type LiftHours, RESORT_IDS, RESORTS } from '../../config/resorts.ts';
import { hm24, hmPlus, localHM, localParts, type When } from './time.ts';
import type { LiftStatus, ResortId, ResortSnapshot } from './types.ts';

// '9 am - 3:45 pm' (Snowbird), '9:00 AM – 4:00 PM' (Snowbasin), '9:00 a.m. to 4 p.m.'.
const HOURS_RE = /(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m/i;

/** Display name -> id slug: 'Aerial Tram' -> 'aerial-tram' (used when the feed has no lift id). */
export const liftId = (name: string): string =>
  name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Posted hours -> 'HH:MM' opening and closing times; both null when the text holds no range ('TBD', 'Closed'). */
export function liftHours(hours: string | null | undefined): { opensAt: string | null; closesAt: string | null } {
  const m = hours ? HOURS_RE.exec(hours) : null;
  if (!m) return { opensAt: null, closesAt: null };
  return {
    opensAt: hm24(`${m[1]}:${m[2] ?? '00'} ${m[3]}m`),
    closesAt: hm24(`${m[4]}:${m[5] ?? '00'} ${m[6]}m`),
  };
}

/** A lift that does not define the ski day (config `outliers`: beginner chairs, odd feed rows). */
const isOutlier = (h: LiftHours, name: string): boolean => (h.outliers ?? []).some((o) => liftId(o) === liftId(name));

/**
 * The day's C.8 lift hours as one span: earliest opening to latest closing of the day and early-season windows,
 * leaving out a window whose lifts are all outliers (Snowbird's Chickadee to 17:00).
 */
export function dayWindow(h: LiftHours): { open: string; close: string } {
  const all = h.early ? [...h.day, h.early] : h.day;
  const windows = all.filter((w) => w.lifts === 'all' || !w.lifts.every((l) => isOutlier(h, l)));
  let open = '23:59';
  let close = '00:00';
  for (const w of windows) {
    if (w.open < open) open = w.open;
    if (w.close > close) close = w.close;
  }
  return { open, close };
}

export type LiftPhase = 'before' | 'day' | 'after';

/** How far the live rows may move first or last chair from the config day window (minutes). */
const CLAMP_MIN = 60;

/** Where a resort's lift day stands at `now` (Denver): its day window and whether Brighton's night lifts run. */
export interface LiftDay {
  phase: LiftPhase; // 'day' also while night lifts run (`night`)
  opens: string; // 'HH:MM' first chair of the day window
  closes: string; // 'HH:MM' last chair of the day window (night riding never extends it)
  night: boolean; // past the day window, inside a posted night window, and the feed reports lifts open or on hold
}

type Lifts = Partial<Pick<ResortSnapshot['lifts'], 'open' | 'hold' | 'list'>> | null | undefined;
type Night = NonNullable<LiftHours['night']>;

/**
 * The day window from the feed's own rows that are not closed and carry both hours; the config is the fallback
 * (Deer Valley runs 08:45-16:30 live against a 9-4 FAQ). A row closing after the night window opens is night riding
 * and never stretches the day, nor does an outlier lift (config `outliers`). Null when no row qualifies (every lift
 * closed overnight).
 */
function liveWindow(list: readonly LiftStatus[] | undefined, h: LiftHours): { open: string; close: string } | null {
  let open = '';
  let close = '';
  for (const l of Array.isArray(list) ? list : []) {
    if (l.state === 'closed' || !l.opensAt || !l.closesAt || l.opensAt >= l.closesAt) continue;
    if ((h.night && l.closesAt > h.night.open) || isOutlier(h, l.name)) continue;
    if (!open || l.opensAt < open) open = l.opensAt;
    if (!close || l.closesAt > close) close = l.closesAt;
  }
  return open && close ? { open, close } : null;
}

/** Night riding runs now: a posted night date and window, and the feed reports lifts open or on hold. */
function nightRuns(night: Night | undefined, lifts: Lifts, now: When): boolean {
  const p = localParts(now);
  if (!night || !p || night.noWeekdays.includes(p.weekday) || night.noDates.includes(p.date)) return false;
  return p.hm >= night.open && p.hm < night.close && (lifts?.open ?? 0) + (lifts?.hold ?? 0) > 0;
}

/**
 * The resort's lift day at `now`: before first chair, inside the day window (or Brighton's night riding), or after
 * last chair. Only a resort with a night config can be night riding: Snowbird keeps 'expected' lifts overnight and
 * Snowbasin stale 'open' rows, and neither is skiing at 23:00.
 */
export function liftDay(id: ResortId, lifts: Lifts, now: When): LiftDay {
  const hours: LiftHours = RESORTS[id].liftHours;
  const cfg = dayWindow(hours);
  const live = liveWindow(lifts?.list, hours);
  // One odd row can never move first or last chair far: the live window stays within CLAMP_MIN of the config's.
  const near = (v: string, c: string) =>
    v < hmPlus(c, -CLAMP_MIN) ? hmPlus(c, -CLAMP_MIN) : v > hmPlus(c, CLAMP_MIN) ? hmPlus(c, CLAMP_MIN) : v;
  const w = live ? { open: near(live.open, cfg.open), close: near(live.close, cfg.close) } : cfg;
  const hm = localHM(now);
  const night = hm >= w.close && nightRuns(hours.night, lifts, now);
  const phase: LiftPhase = hm < w.open ? 'before' : hm < w.close || night ? 'day' : 'after';
  return { phase, opens: w.open, closes: w.close, night };
}

const inSeason = (season: ResortSnapshot['season'] | undefined): boolean =>
  season === 'open' || season === 'closed-for-day';

/**
 * Lifts are running: the resort is in season (open or closed for the day) and inside its day window (liftDay). Only
 * then is a closed lift or gate news (red ◆ Closed); pre-season, unknown and outside those hours it is the expected
 * grey ◌ Closed. Night riding (Brighton) does not count: a closed day lift at 7 pm is no news.
 */
export function liftsRunning(id: ResortId, data: Partial<ResortSnapshot> | null | undefined, now: When): boolean {
  if (!inSeason(data?.season)) return false;
  const d = liftDay(id, data?.lifts, now);
  return d.phase === 'day' && !d.night;
}

/** After first chair, nothing turning yet is a slow start (amber Holds) for this long, then a closure (red). */
export const START_GRACE_MIN = 45;

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Whole-resort closure wording in a staff banner ('The resort is closed today', 'Alta will not open today due to
 * avalanche danger', 'No lifts will operate today'). A lift, run or area that is closed is not it: the subject must
 * be the resort itself ('the resort', 'the mountain', 'we', 'all lifts' or its own name).
 */
export function closureNotice(alerts: readonly string[] | null | undefined, resortName: string): boolean {
  const subject = `(?:the\\s+)?(?:resort|mountain|ski\\s+area|we|all\\s+(?:lifts|terrain)|${esc(resortName)}(?:\\s+(?:ski\\s+area|resort|mountain))?)`;
  const res = [
    new RegExp(
      `\\b${subject}\\s+(?:is|are|will\\s+be|remains?|will\\s+remain)\\s+closed\\b(?!\\s+(?:to|for)\\s+(?:uphill|hiking|sledding))`,
      'i',
    ),
    new RegExp(`\\b${subject}\\s+(?:will\\s+not|won['’]t|cannot|can['’]t)\\s+(?:open|operate)\\b`, 'i'),
    /\bno\s+lifts?\s+(?:will\s+)?(?:operate|run|open)\b/i,
    /^\s*(?:the\s+resort\s+is\s+)?closed\s+(?:today|for\s+the\s+day)\b/i,
  ];
  return (alerts ?? []).some((a) => typeof a === 'string' && res.some((re) => re.test(a)));
}

/** With no resort in season (or no rows yet) the evening switch falls back to this local time. */
export const LAST_CHAIR_FALLBACK = '16:30';

type Rows = Partial<Record<ResortId, { data: Partial<ResortSnapshot> | null } | undefined>> | null | undefined;

/**
 * Today's last chair: the latest day-window close among in-season resorts (live rows first, config fallback;
 * Brighton night riding and outlier lifts ignored), else LAST_CHAIR_FALLBACK. On the Dec 2026 rows: 16:30 (Alta's
 * Collins and Sunnyside, Snowbird's Wilbere, Deer Valley's Silver Lake).
 */
export function lastChair(resorts: Rows, now: When): string {
  let close = '';
  for (const id of RESORT_IDS) {
    const data = resorts?.[id]?.data;
    if (!data || !inSeason(data.season)) continue;
    const c = liftDay(id, data.lifts, now).closes;
    if (c > close) close = c;
  }
  return close || LAST_CHAIR_FALLBACK;
}

/** From today's last chair (inclusive) to midnight: the briefing card then leads with tomorrow. */
export function afterLastChair(resorts: Rows, now: When): boolean {
  const hm = localHM(now);
  return hm !== '' && hm >= lastChair(resorts, now);
}
