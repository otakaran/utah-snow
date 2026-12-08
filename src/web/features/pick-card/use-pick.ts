// Pick signals (spec §8.2, §10): the crew pick, the "as me" pick and the 15:00 tomorrow run, recomputed once a
// minute or when the snapshot, tracker, settings or crew choice change. The wall, the ★ flags and the resort cards
// read `crewPick` (today until midnight); the card reads `shownPick`, which from the last chair is tomorrow's run.
import { computed } from '@preact/signals';
import { driveMatrix, liveDelays } from '../../../shared/geo.ts';
import { addDays, localDate } from '../../../shared/time.ts';
import type { PickArgs, PickResult, PickScope } from '../../../shared/types.ts';
import { customDrive } from '../../data/drive.ts';
import { baseInfo, skiFraction, units } from '../../data/settings.ts';
import { serverNow, snapshot } from '../../data/snapshot.ts';
import { people, pickTracker } from '../../data/tracker.ts';
import { pickFlag } from './labels.ts';
import { cardPicks, flagResult, isEvening, type PickTarget, runPick } from './pick-adapter.ts';
import { crewIds, crewIdsOn, effectiveView, me } from './prefs.ts';

const minute = computed(() => Math.floor(serverNow.value / 60_000) * 60_000);

/** Free-flow minutes (a custom base: /api/drive results, else the nearest preset's row) and live delays. */
export const drive = computed(() => {
  const b = baseInfo.value;
  const m = driveMatrix(b, customDrive.value?.results);
  return { ...m, live: liveDelays(snapshot.value, b, minute.value) };
});

function run(scope: PickScope, memberIds: readonly string[], target: PickTarget): PickResult | null {
  const snap = snapshot.value;
  if (!snap) return null;
  const b = baseInfo.value;
  const args: PickArgs = {
    snap,
    tracker: pickTracker.value,
    nowMs: minute.value,
    scope,
    memberIds,
    base: b.id === 'custom' ? { lat: b.lat, lon: b.lon } : b.id,
    drive: drive.value.min,
    liveDelayMin: drive.value.live,
    skiFraction: skiFraction.value,
    units: units.value,
  };
  return runPick(args, target);
}

/** The crew pick: everyone going today (the wall and the "Today's pick" outlines use this). */
export const crewPick = computed<PickResult | null>(() => run('crew', crewIds.value, 'today'));

/** The "as me" pick, or null when `me` is not a tracker person. */
export const mePick = computed<PickResult | null>(() => {
  const m = me.value;
  return m ? run('me', [m.id], 'today') : null;
});

/** One "as me" pick per tracker person (the tracker's thresholds table); lazy, so only that page pays for it. */
export const personPicks = computed(() =>
  people.value.map((p) => ({ id: p.id, name: p.name, pick: run('me', [p.id], 'today') })),
);

/** Today's result for the current [Crew | As me] choice. */
const todayPick = computed<PickResult | null>(() =>
  effectiveView.value === 'me' && mePick.value ? mePick.value : crewPick.value,
);

/** From 15:00 on the eve of a trip day: the crew's forecast-based run for tomorrow (tomorrow's chips), else null. */
const crewTomorrow = computed<PickResult | null>(() => {
  const today = localDate(minute.value);
  return today ? run('crew', crewIdsOn(addDays(today, 1)), 'tomorrow') : null;
});

/** The tomorrow run in the shown scope ([Crew | As me]). */
export const tomorrowPick = computed<PickResult | null>(() => {
  const m = me.value;
  return effectiveView.value === 'me' && m ? run('me', [m.id], 'tomorrow') : crewTomorrow.value;
});

/**
 * The crew result every ★ flag and the wall show: today's (or the trip-start preview) until midnight, except on the
 * trip's eve after the last chair, when the preview and tomorrow's run cover the same day and the card already
 * shows tomorrow's: then that one, so Dec 27 has one answer everywhere.
 */
export const flagPick = computed<PickResult | null>(() =>
  flagResult(crewPick.value, crewTomorrow.value, isEvening(snapshot.value, minute.value)),
);

/** The ★ flag's words for flagPick's day ("Today's pick", "Preview pick", the trip eve's "Tomorrow's pick"). */
export const flagWords = computed<string>(() => pickFlag(flagPick.value?.mode));

const card = computed(() => cardPicks(todayPick.value, tomorrowPick.value, isEvening(snapshot.value, minute.value)));

/** What the card shows: today's pick (or the preview), and from the last chair tomorrow's run. */
export const shownPick = computed<PickResult | null>(() => card.value.shown);

/** The outlook slot under it: tomorrow's outlook, or in the evening a recap of today's pick (`recap`). */
export const sidePick = computed(() => ({ r: card.value.side, recap: card.value.recap }));
