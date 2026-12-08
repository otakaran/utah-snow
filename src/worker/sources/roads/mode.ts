// The roads job's 'udot:roads' row (UdotRoadsState) for /api/health. Pure. The canary is the newest `at` among the
// configured travel-time signs: UDOT restamps every travel sign at least hourly even when its minutes are unchanged
// (seen 2026-12-08: unchanged 6200 S times restamped 03:17Z -> 04:17Z), while blank advisory signs keep a stamp for
// weeks, so only travel signs count. A frozen canary is how a month of frozen signs would have shown up.
import { CORRIDORS } from '../../../../config/roads.ts';
import { isoToMs } from '../../../shared/time.ts';
import type { RoadStatus, UdotRoadsState } from '../../../shared/types.ts';
import type { RoadsRaw } from './raw.ts';
import { KEYED_ENDPOINTS, missingSigns } from './udot-keyed.ts';

export const UDOT_ROW = 'udot:roads';

/** 'all 400' when every keyed list fell back for one reason, else '<endpoint> <why>' per list in a fixed order. */
function reasonOf(fallback: RoadsRaw['fallback']): string | null {
  const list = KEYED_ENDPOINTS.flatMap((ep) => (fallback?.[ep] ? [[ep, fallback[ep]] as const] : []));
  if (!list.length) return null;
  const whys = new Set(list.map(([, why]) => why));
  if (list.length === KEYED_ENDPOINTS.length && whys.size === 1) return `all ${list[0]?.[1]}`;
  return list.map(([ep, why]) => `${ep} ${why}`).join(', ');
}

export function udotState(raw: RoadsRaw, rows: Record<string, RoadStatus>): UdotRoadsState {
  const reason = reasonOf(raw.fallback);
  let signsAt: string | null = null;
  let newest = Number.NEGATIVE_INFINITY;
  const seen = Object.values(rows).map((r) => r.signsSeenAt ?? null);
  const signsSeenAt = seen.reduce((a, b) => ((isoToMs(b) ?? 0) > (isoToMs(a) ?? 0) ? b : a), null);
  for (const row of Object.values(rows)) {
    const travel: readonly string[] = CORRIDORS[row.corridor].signs.travel;
    for (const s of row.signs) {
      const ms = travel.includes(s.id) ? isoToMs(s.at) : null;
      if (ms !== null && ms > newest) [signsAt, newest] = [s.at, ms];
    }
  }
  return {
    mode: !raw.keyed ? 'keyless' : reason ? 'keyed-fallback' : 'keyed',
    reason,
    signsAt,
    signsSeenAt,
    signsMissing: missingSigns(raw.signs),
  };
}
