// /api/health `watch`: the daily watch's last report (row obs:watch, POST /api/debug/observe): when it ran and a
// status per site. A `needs-code` site (its page answered but yielded none of the ids the watch expects, or the
// check threw) is a `watch:<site>` warning; a report older than OBS_FRESH_MS (3 days) is `watch:stale`. Warnings
// only: the site keeps running on config and the runtime rules. Before the first report the block is null.
import { isObj } from '../../../shared/json.ts';
import { obsFresh } from '../../../shared/observe.ts';
import type { WatchStatus } from '../../../shared/types.ts';

export interface WatchHealth {
  block: { at: string; sites: Record<string, WatchStatus> } | null;
  warnings: string[];
}

export function watchHealth(row: Record<string, unknown> | null, now: number): WatchHealth {
  if (!row || typeof row.observedAt !== 'string' || !isObj(row.sites)) return { block: null, warnings: [] };
  const sites = row.sites as Record<string, WatchStatus>;
  const warnings = Object.entries(sites)
    .filter(([, status]) => status === 'needs-code')
    .map(([site]) => `watch:${site}`);
  if (!obsFresh(row.observedAt, now)) warnings.push('watch:stale');
  return { block: { at: row.observedAt, sites }, warnings };
}
