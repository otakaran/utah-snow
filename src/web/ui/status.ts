// Status vocabulary shared by StatusChip and FreshnessBadge (tokens.css header): every state is a tone (color),
// a glyph shape and a word, never color alone. ok ● circle, warn ▲ triangle, bad ◆ diamond, off ◌ dashed ring.
import { RESORTS } from '../../../config/resorts.ts';
import { closureNotice } from '../../shared/closure.ts';
import { type Badge, usable } from '../../shared/freshness.ts';
import { liftDay, START_GRACE_MIN } from '../../shared/lifts.ts';
import { hm12, hmPlus, isoToMs, localDate, localHM } from '../../shared/time.ts';
import type { Block, LiftState, ResortId, ResortSnapshot, RoadState } from '../../shared/types.ts';

export type Tone = 'ok' | 'warn' | 'bad' | 'off';

export interface StatusWord {
  tone: Tone;
  word: string;
}

export const BADGE_TONE: Record<Badge, Tone> = { green: 'ok', amber: 'warn', red: 'bad', grey: 'off' };

export const ROAD_STATUS: Record<RoadState, StatusWord> = {
  open: { tone: 'ok', word: 'Open' },
  traction: { tone: 'warn', word: 'Traction law' },
  delays: { tone: 'warn', word: 'Delays' },
  'closure-scheduled': { tone: 'warn', word: 'Closing' },
  'uphill-restricted': { tone: 'warn', word: 'Uphill restricted' },
  closed: { tone: 'bad', word: 'Closed' },
  interlodge: { tone: 'bad', word: 'Interlodge' },
  unknown: { tone: 'off', word: 'Unknown' },
};

export const LIFT_STATUS: Record<LiftState, StatusWord> = {
  open: { tone: 'ok', word: 'Open' },
  hold: { tone: 'warn', word: 'Hold' },
  scheduled: { tone: 'off', word: 'Scheduled' },
  closed: { tone: 'bad', word: 'Closed' },
  unknown: { tone: 'off', word: 'Unknown' },
};

/**
 * The freshness word under a resort that has not opened yet: its chip says PRE-SEASON, so a grey badge says
 * 'Pre-season' too, not the badge's own 'Off-season'. Undefined keeps the badge's word (OK, Stale, Down).
 */
export const resortFreshWord = (badge: Badge | null, season: string | undefined): string | undefined =>
  badge === 'grey' && season === 'preseason' ? 'Pre-season' : undefined;

/** The word a stale status shows: 'Last known: Open?' (a stale road never claims a solid OPEN). */
export const lastKnown = (word: string): string => `Last known: ${word}?`;

/** Stale data never shows a solid state (the chip turns into 'Last known: Open?'). */
export const isStale = (fresh: Badge | null): boolean => fresh === 'amber' || fresh === 'red';

/** A resort's status word; `hedge`: a stale row reads 'Last known: …?' (only words that claim the lifts' state now). */
export interface ResortWord extends StatusWord {
  hedge: boolean;
}

const word = (tone: Tone, w: string, hedge = false): ResortWord => ({ tone, word: w, hedge });

/**
 * Explicit closure evidence: a banner on a usable row, posted today by its own stamp (`alertsAt`), saying the whole
 * resort is closed all day. When the row was fetched says nothing about when a banner went up (yesterday's stays
 * up overnight), so a banner without its own stamp never changes the word: the lift rule decides.
 */
function closedNotice(block: Block<Partial<ResortSnapshot>>, id: ResortId, now: number): boolean {
  const d = block.data;
  if (!d?.alerts || !d.alertsAt || !usable(block.meta, now)) return false;
  const today = d.alerts.filter((_, i) => {
    const ms = isoToMs(d.alertsAt?.[i] ?? null);
    return ms !== null && ms <= now && localDate(ms) === localDate(now);
  });
  return closureNotice(today, RESORTS[id].name);
}

/** A row's lift tally: from its own list when it has one (a count can be zeroed or stale), else its counts. */
function tally(l: Partial<ResortSnapshot['lifts']>): { open: number; hold: number; idle: boolean; listed: boolean } {
  const list = Array.isArray(l.list) ? l.list : [];
  if (list.length === 0) return { open: l.open ?? 0, hold: l.hold ?? 0, idle: false, listed: false };
  const n = (s: LiftState) => list.filter((x) => x.state === s).length;
  return { open: n('open'), hold: n('hold'), idle: list.some((x) => x.state !== 'closed'), listed: true };
}

/**
 * The one clock-aware status word of a resort, for the briefing card and the resort head alike (owner decision,
 * 2026-12-07; review fix 2026-12-08). Before first chair every in-season resort reads grey 'Opens 9:15 AM', whatever
 * its feed says overnight (Brighton's rows read Closed all night; Alta's report stamp moves every morning): only a
 * closure banner stamped today (closedNotice) turns it red. In the lift day the lifts' own rows decide (their
 * counts only when a row has no list): green needs a lift open (a row without lifts never reads green); nothing turning yet is amber Holds for
 * START_GRACE_MIN after first chair, then red Closed today only when every listed lift's own status is closed (a
 * count never says closed: Brighton zeroed its counts over six Scheduled lifts). After last chair: grey 'Closed for
 * the day'. Only the lift-day words hedge when stale: the phase, not the tone, decides.
 */
export function resortWord(block: Block<Partial<ResortSnapshot>> | undefined, id: ResortId, now: number): ResortWord {
  const data = block?.data;
  if (!data?.season) return word('off', 'No report');
  if (data.season === 'preseason') return word('off', 'Pre-season');
  if (data.season === 'unknown') return word('off', 'Unknown');
  const day = liftDay(id, data.lifts, now);
  if (day.phase === 'after') return word('off', 'Closed for the day');
  if (block && closedNotice(block, id, now)) return word('bad', 'Closed today', true);
  if (day.phase === 'before') return word('off', `Opens ${hm12(day.opens)}`);
  const l = tally(data.lifts ?? {});
  if (l.open > 0) return l.hold > 0 ? word('warn', 'Holds', true) : word('ok', 'Open', true);
  const starting = localHM(now) < hmPlus(day.opens, START_GRACE_MIN);
  if (starting || !l.listed || l.idle) return word('warn', 'Holds', true);
  return word('bad', 'Closed today', true);
}
