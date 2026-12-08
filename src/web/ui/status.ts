// Status vocabulary shared by StatusChip and FreshnessBadge (tokens.css header): every state is a tone (color),
// a glyph shape and a word, never color alone. ok ● circle, warn ▲ triangle, bad ◆ diamond, off ◌ dashed ring.
import { type Badge, badge } from '../../shared/freshness.ts';
import { liftDay } from '../../shared/lifts.ts';
import { hm12, isoToMs, localDate, localHM } from '../../shared/time.ts';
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

/** A closure posted this morning (05:00 or later on today's date) on a fresh row: news before first chair. */
function postedToday(block: Block<Partial<ResortSnapshot>>, now: number): boolean {
  const at = block.data?.snow?.reportAt;
  const ms = isoToMs(at);
  if (!at || ms === null || ms > now || badge(block.meta, now) !== 'green') return false;
  return localDate(at) === localDate(now) && localHM(at) >= '05:00';
}

/**
 * The one clock-aware status word of a resort, for the briefing card and the resort head alike (owner decision,
 * 2026-12-07). Before first chair every in-season resort reads grey 'Opens 9:15 AM', whatever its feed says
 * overnight (Brighton and MtnPowder post all-closed nights), unless a fresh row posted a closure today after 05:00.
 * Inside the lift day (or Brighton's night riding): green Open, amber Holds, red Closed today. After last chair:
 * grey 'Closed for the day'. Only the lift-day words hedge when stale: the phase, not the tone, decides.
 */
export function resortWord(block: Block<Partial<ResortSnapshot>> | undefined, id: ResortId, now: number): ResortWord {
  const data = block?.data;
  if (!data?.season) return word('off', 'No report');
  if (data.season === 'preseason') return word('off', 'Pre-season');
  if (data.season === 'unknown') return word('off', 'Unknown');
  const closed = data.season === 'closed-for-day';
  const day = liftDay(id, data.lifts, now);
  if (day.phase === 'after') return word('off', 'Closed for the day');
  if (day.phase === 'before') {
    return closed && block && postedToday(block, now)
      ? word('bad', 'Closed today', true)
      : word('off', `Opens ${hm12(day.opens)}`);
  }
  if (closed) return word('bad', 'Closed today', true);
  return (data.lifts?.hold ?? 0) > 0 ? word('warn', 'Holds', true) : word('ok', 'Open', true);
}
