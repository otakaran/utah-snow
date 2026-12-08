// The roads job's 'udot:roads' row (UdotRoadsState) for /api/health. Pure. The canary is the newest `at` among the
// configured travel-time signs: UDOT restamps every travel sign at least hourly even when its minutes are unchanged
// (seen 2026-12-08: unchanged 6200 S times restamped 03:17Z -> 04:17Z), while blank advisory signs keep a stamp for
// weeks, so only travel signs count. A frozen canary is how a month of frozen signs would have shown up.
import { CORRIDORS } from '../../../../config/roads.ts';
import { isoToMs } from '../../../shared/time.ts';
import type { RoadStatus, UdotRoadsState } from '../../../shared/types.ts';
import type { RoadsRaw } from './raw.ts';

export const UDOT_ROW = 'udot:roads';

export function udotState(raw: RoadsRaw, rows: Record<string, RoadStatus>): UdotRoadsState {
  const fallback = Object.entries(raw.fallback ?? {});
  let signsAt: string | null = null;
  let newest = Number.NEGATIVE_INFINITY;
  for (const row of Object.values(rows)) {
    const travel: readonly string[] = CORRIDORS[row.corridor].signs.travel;
    for (const s of row.signs) {
      const ms = travel.includes(s.id) ? isoToMs(s.at) : null;
      if (ms !== null && ms > newest) [signsAt, newest] = [s.at, ms];
    }
  }
  return {
    mode: !raw.keyed ? 'keyless' : fallback.length ? 'keyed-fallback' : 'keyed',
    reason: fallback.length ? fallback.map(([ep, why]) => `${ep} ${why}`).join(', ') : null,
    signsAt,
  };
}
