// The only file that calls the pick engine (spec §10, src/shared/pick/). A throw inside the engine (an unexpected
// payload shape) must never take the briefing down, so it degrades to "no pick" for that minute. Also the pure rule
// for what the card leads with (owner decision 2026-12-07, "evening mode at last lift close").
import { afterLastChair } from '../../../shared/lifts.ts';
import { pick, pickTomorrow } from '../../../shared/pick/index.ts';
import type { PickArgs, PickResult, Snapshot } from '../../../shared/types.ts';

export type PickTarget = 'today' | 'tomorrow';

/** The main pick ('today': today, the trip-start preview, or post) or the 15:00 tomorrow outlook (else null). */
export function runPick(args: PickArgs, target: PickTarget): PickResult | null {
  try {
    return target === 'today' ? pick(args) : pickTomorrow(args);
  } catch {
    return null;
  }
}

/** From today's last chair (shared/lifts.ts lastChair: the latest close among in-season resorts, else 16:30). */
export const isEvening = (snap: Snapshot | null, nowMs: number): boolean => afterLastChair(snap?.resorts, nowMs);

export interface CardPicks {
  shown: PickResult | null; // the card's main result
  side: PickResult | null; // the TomorrowOutlook slot: tomorrow's outlook, or in the evening today's recap
  recap: boolean; // `side` is today's pick, recapped under tomorrow's
}

/**
 * What the card leads with: from the last chair to midnight, tomorrow's run whenever there is one (the Dec 26 eve
 * included), with today's pick as a one-line recap (none when "today" was the trip-start preview: that covers the
 * same day). Before the switch the main run leads, with tomorrow's outlook unless it covers the same day (the
 * preview on Dec 26). At midnight pickTomorrow() turns null and the card is today's again.
 */
export function cardPicks(main: PickResult | null, tomorrow: PickResult | null, evening: boolean): CardPicks {
  if (evening && tomorrow) {
    return { shown: tomorrow, side: main?.mode === 'today' ? main : null, recap: true };
  }
  const side = tomorrow && tomorrow.date !== main?.date ? tomorrow : null;
  return { shown: main, side, recap: false };
}

/**
 * The crew result for every ★ flag and the wall: today's (or the trip-start preview) until midnight, except when
 * the preview and tomorrow's run cover the same day after the last chair (the trip's eve): then tomorrow's run, so
 * the card, the flags and the wall give one answer.
 */
export function flagResult(main: PickResult | null, tomorrow: PickResult | null, evening: boolean): PickResult | null {
  const sameDay = main?.mode === 'preview' && tomorrow !== null && tomorrow.date === main.date;
  return sameDay && evening ? tomorrow : main;
}
