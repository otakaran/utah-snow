// The /api/health `udot` block: how the last roads run read UDOT (the roads job's udot:roads row, UdotRoadsState)
// and the travel-sign canary, so "green but frozen" (Nov 2026: a month of frozen signs under a green health) shows.
// - keyed-fallback (a keyed list failed and came from the keyless List: a bad, revoked or throttled key) is a
//   warning: the rows still fill.
// - Canary = the newest `at` among the nine configured travel-time signs. UDOT restamps every travel sign at least
//   hourly even when its minutes are unchanged; in three captures (2026-12-07/08) the newest was 1-12 min old and no
//   travel sign statewide was older than 102 min. Past 3 h it is a warning (the site has then dropped every sign's
//   minutes: shared/geo.ts signCurrent); past UPSTREAM_GRACE_MIN (6 h, the same grace as an upstream outage) or
//   with no travel sign at all it fails ?strict=1. Before the roads job's first run there is no canary.
// - signsMissing: configured sign names a valid keyed sign list lacked (they are carried, then muted): a warning.
// - signsSeenAt: the last complete sign pull. Unseen for over SIGNS_UNSEEN_MIN (60) is a warning: the rows then
//   ignore their carried sign text and minutes (roads/sign-carry.ts), and the canary above fails if it lasts.
import { UPSTREAM_GRACE_MIN } from '../../../../config/schedule.ts';
import { isoToMs, isoUtc, MIN } from '../../../shared/time.ts';
import type { UdotRoadsState } from '../../../shared/types.ts';
import { SIGNS_UNSEEN_MIN } from '../../sources/roads/sign-carry.ts';

export const SIGNS_WARN_MIN = 180;
export const SIGNS_FAIL_MIN = UPSTREAM_GRACE_MIN;
const MODES: readonly string[] = ['keyed', 'keyless', 'keyed-fallback'] satisfies UdotRoadsState['mode'][];

export interface UdotHealth {
  block: UdotRoadsState & { ranAt: string | null; signsAgeMin: number | null; signsSeenAt: string | null };
  warnings: string[];
  failures: string[];
}

/** `row` = the udot:roads payload (null before the first run), `okAt` its last write, `keyed` = UDOT_API_KEY set. */
export function udotHealth(row: Record<string, unknown> | null, okAt: number | null, now: number, keyed: boolean) {
  const mode = MODES.includes(String(row?.mode)) ? (row?.mode as UdotRoadsState['mode']) : keyed ? 'keyed' : 'keyless';
  const reason = typeof row?.reason === 'string' ? row.reason : null;
  const signsAt = typeof row?.signsAt === 'string' ? row.signsAt : null;
  const ms = isoToMs(signsAt);
  const age = ms === null ? null : Math.round((now - ms) / MIN);
  const signsSeenAt = typeof row?.signsSeenAt === 'string' ? row.signsSeenAt : null;
  const seenMs = isoToMs(signsSeenAt);
  const out: UdotHealth = {
    block: { mode, reason, signsAt, signsSeenAt, ranAt: okAt === null ? null : isoUtc(okAt), signsAgeMin: age },
    warnings: [],
    failures: [],
  };
  if (mode === 'keyed-fallback') out.warnings.push(`udot:keyed-fallback(${reason ?? 'unknown'})`);
  const missing = typeof row?.signsMissing === 'number' ? row.signsMissing : 0;
  if (missing > 0) out.warnings.push(`udot-signs:missing ${missing}`);
  if (!row) return out;
  if (row && 'signsSeenAt' in row && (seenMs === null || now - seenMs > SIGNS_UNSEEN_MIN * MIN)) {
    out.warnings.push(`udot-signs:unseen${seenMs === null ? '' : ` ${Math.round((now - seenMs) / MIN)}m`}`);
  }
  if (age === null) out.failures.push('udot-signs:none');
  else if (age > SIGNS_FAIL_MIN) out.failures.push(`udot-signs:${age}m`);
  else if (age > SIGNS_WARN_MIN) out.warnings.push(`udot-signs:${age}m`);
  return out;
}
