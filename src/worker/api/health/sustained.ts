// /api/health `sustained`: true when a ?strict=1 failure has lasted long enough that nothing will heal it by itself,
// so the scheduled health run (.github/workflows/health.yml) goes red; any other failure is a run annotation only.
// - cron-stale: the last tick is over CRON_SUSTAINED_MIN old (the DO alarm chain and tick.yml had their chance), or
//   no tick ever ran.
// - red:<rows>: a red critical row whose last success is over SUSTAINED_FAIL_MIN old, or that never succeeded.
// - cpu-suspect never is: its counter is per Denver day, so three bad ticks (15 min) reach it. A job killed on every
//   tick turns its rows red, and the red: rule above covers that after SUSTAINED_FAIL_MIN.
// - nws-points: a grid or zone moved, which only a config edit fixes.
// - udot-signs: the newest travel sign is over SUSTAINED_FAIL_MIN old, or there is none.
import { CRON_SUSTAINED_MIN, SUSTAINED_FAIL_MIN } from '../../../../config/schedule.ts';
import { MIN } from '../../../shared/time.ts';

export interface SustainedInput {
  now: number;
  tickAt: number | null; // cron:last start
  cronStale: boolean; // 'cron-stale' is among the failures
  brokenOkAt: readonly (number | null)[]; // ok_at of each red critical row that fails strict
  pointChanges: boolean; // an nws-points failure
  udotFailed: boolean; // a udot-signs failure
  udotSignsAgeMin: number | null;
}

const longAgo = (at: number | null, now: number): boolean => at === null || now - at > SUSTAINED_FAIL_MIN * MIN;

export function isSustained(i: SustainedInput): boolean {
  if (i.cronStale && (i.tickAt === null || i.now - i.tickAt > CRON_SUSTAINED_MIN * MIN)) return true;
  if (i.brokenOkAt.some((okAt) => longAgo(okAt, i.now))) return true;
  if (i.pointChanges) return true;
  return i.udotFailed && (i.udotSignsAgeMin === null || i.udotSignsAgeMin > SUSTAINED_FAIL_MIN);
}
