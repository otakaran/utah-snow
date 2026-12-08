// Which sign views a corridor row keeps, and how long a carried view may still drive it. Pure.
// A keyed body or a complete keyless full pull observes every sign (signsSeenAt = now; keyed every tick, keyless
// every 20 min). Ticks that do not (a keyless search-only tick, or every sign fetch failing) carry the previous
// row's views. A carried view keeps its closure, traction, delay, lot-full text and travel minutes for
// SIGNS_UNSEEN_MIN (one or two missed pulls); after that it is shown without them (lines and `at` only) and the
// row says the signs are unobserved, so a days-old "CANYON CLOSED" page no longer closes the canyon. Posts, events
// and the resort feeds keep driving the state meanwhile.
import { isoToMs, isoUtc, MIN } from '../../../shared/time.ts';
import type { RoadStatus } from '../../../shared/types.ts';
import type { Signal } from './raw.ts';
import type { SignView } from './signs.ts';

export const SIGNS_UNSEEN_MIN = 60;
export const SIGNS_SOURCE = 'UDOT signs';

export interface CorridorSigns {
  signs: SignView[];
  seenAt: string | null; // RoadStatus.signsSeenAt
  note: Signal | null; // a crossChecks note on every unobserved tick that carries a view (or once seen)
}

/**
 * `ids` in display order; `fresh(id)` = this tick's view; `complete` = this tick observed every sign, so a sign
 * missing from it is gone.
 */
export function carrySigns(
  ids: readonly string[],
  fresh: (id: string) => SignView | undefined,
  complete: boolean,
  prev: RoadStatus | null,
  now: number,
): CorridorSigns {
  const seenAt = complete ? isoUtc(now) : (prev?.signsSeenAt ?? null);
  const unseen = now - (isoToMs(seenAt) ?? Number.NEGATIVE_INFINITY) > SIGNS_UNSEEN_MIN * MIN;
  const signs: SignView[] = [];
  let carried = 0;
  for (const id of ids) {
    const view = fresh(id);
    if (view) signs.push(view);
    else if (!complete) {
      const old = prev?.signs.find((s) => s.id === id);
      if (!old) continue;
      carried++; // muted views count too: they are carried empty while the signs stay unobserved
      signs.push(unseen ? { ...old, travel: [], advisory: null } : old);
    }
  }
  const raw = `${seenAt ? `not observed since ${seenAt}` : 'never observed'}; carried sign text and minutes ignored`;
  return {
    signs,
    seenAt,
    note: unseen && (carried > 0 || seenAt !== null) ? { source: SIGNS_SOURCE, raw, state: 'unknown' } : null,
  };
}
