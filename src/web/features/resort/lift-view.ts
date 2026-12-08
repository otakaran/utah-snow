// Pure view helpers for the resort page's lift and gate lists (spec §8.7.4): the status plate under the C.8
// "closed is news only while lifts run" rule (open plates go quiet outside hours too), the one state every gate shares, and the list's "as of" age.
import { SEASON_FLOOR } from '../../../../config/resorts.ts';
import { liftDay, liftsRunning } from '../../../shared/lifts.ts';
import { formatClock, formatLocalDate, isoToMs, localDate } from '../../../shared/time.ts';
import type { Gate, LiftState, LiftStatus, ResortId, ResortSnapshot } from '../../../shared/types.ts';
import { LIFT_STATUS, type StatusWord } from '../../ui/status.ts';

/** 'day': lifts run (liftsRunning); 'night': only Brighton's night lifts run; 'off': outside hours or out of season. */
export type LiftClock = 'day' | 'night' | 'off';

export function liftClock(id: ResortId, r: Partial<ResortSnapshot> | null | undefined, now: number): LiftClock {
  if (liftsRunning(id, r, now)) return 'day';
  const inSeason = r?.season === 'open' || r?.season === 'closed-for-day';
  return inSeason && liftDay(id, r?.lifts, now).night ? 'night' : 'off';
}

/**
 * Lift or gate plate: Closed is the red ◆ plate only while lifts run, else the grey ◌ 'Closed'. Outside hours an
 * 'open' or 'hold' row (Snowbasin keeps 'open' rows overnight) keeps its word in the quiet off tone.
 */
export function liftWord(state: LiftState, clock: LiftClock): StatusWord {
  const w = LIFT_STATUS[state] ?? LIFT_STATUS.unknown;
  if (state === 'closed' && clock !== 'day') return { tone: 'off', word: w.word };
  if ((state === 'open' || state === 'hold') && clock === 'off') return { tone: 'off', word: w.word };
  return w;
}

/** The state every gate shares, else null (also for an empty list). */
export function sharedState(gates: readonly Gate[]): LiftState | null {
  const first = gates[0]?.state;
  return first && gates.every((g) => g.state === first) ? first : null;
}

/** Newest `updatedAt` of the list (the original string), or null when no lift carries one. */
export function newestUpdate(list: readonly LiftStatus[]): string | null {
  let best: string | null = null;
  let bestMs = Number.NEGATIVE_INFINITY;
  for (const l of list) {
    const ms = isoToMs(l.updatedAt);
    if (ms !== null && ms > bestMs) {
      best = l.updatedAt ?? null;
      bestMs = ms;
    }
  }
  return best;
}

/** A lift row's raw label and note belong to today: no `updatedAt`, or one on today's Denver date. */
export const updatedToday = (updatedAt: string | null | undefined, today: string): boolean =>
  !updatedAt || localDate(updatedAt) === today;

/**
 * Heading caption: 'as of 10:28 AM' today, 'as of Apr 26' before; a pre-season list still stamped before
 * SEASON_FLOOR shows "last season's hours" instead of a misleading date; '' when unknown.
 */
export function asOf(updatedAt: string | null, today: string, season?: ResortSnapshot['season']): string {
  if (!updatedAt) return '';
  const date = localDate(updatedAt);
  if (date === today) return `as of ${formatClock(updatedAt)}`;
  if (season === 'preseason' && date < SEASON_FLOOR) return "last season's hours";
  return `as of ${formatLocalDate(updatedAt, 'md')}`;
}
