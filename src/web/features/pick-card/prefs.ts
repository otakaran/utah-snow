// Pick view state derived from data/settings.ts (utahsnow.me, .pickView, .crewToday: a crew per date) and the tracker people.
import { computed } from '@preact/signals';
import { localDate } from '../../../shared/time.ts';
import type { PickScope } from '../../../shared/types.ts';
import { crewIdsFor, me as meSetting, pickView, setCrewFor } from '../../data/settings.ts';
import { serverNow } from '../../data/snapshot.ts';
import { people } from '../../data/tracker.ts';

export { chipDate } from './labels.ts';

/** The tracker person "I am" (null when unset, skipped or not in the tracker). */
export const me = computed(() => people.value.find((p) => p.id === meSetting.value) ?? null);

/** The view the card shows: "As me" only when `me` is a tracker person. */
export const effectiveView = computed<PickScope>(() => (me.value ? pickView.value : 'crew'));

const today = computed(() => localDate(serverNow.value));

/** Ids of the people going on `date`: that day's chip choice, else everyone in the tracker. */
export function crewIdsOn(date: string): string[] {
  const all = people.value.map((p) => p.id);
  const chosen = crewIdsFor(date);
  return chosen ? all.filter((id) => chosen.includes(id)) : all;
}

/** Ids of the people going today (the wall, the ★ flags, the resort cards' days left). */
export const crewIds = computed<string[]>(() => crewIdsOn(today.value));

/**
 * Toggles one person in the crew of `date` (a crew chip: today, or tomorrow while the evening card shows it). Each
 * date keeps its own choice, so an evening tap for tomorrow never changes today's pick, flags or wall.
 */
export function toggleCrew(id: string, date: string): void {
  const cur = crewIdsOn(date);
  setCrewFor(date, cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id], today.peek());
}
