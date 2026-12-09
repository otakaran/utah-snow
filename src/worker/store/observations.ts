// Observation rows (shared/types/observe.ts) in source_state: written only by POST /api/debug/observe, read by the
// youtube job (`reads`), the snapshot (`dvSoldOut`) and /api/health (`watch`). They are not sources: health and the
// snapshot leave them out of `sources` (isObsRow). fetched_at = ok_at = the post's time, so tick-state loads them.
import { isObj } from '../../shared/json.ts';
import { isoUtc } from '../../shared/time.ts';
import type { ObsVideo, ObsYtRow, YtChannel } from '../../shared/types.ts';

export const OBS_YT = 'obs:yt';
export const OBS_DV_SOLD_OUT = 'obs:dv-sold-out';
export const OBS_WATCH = 'obs:watch';
export const isObsRow = (id: string): boolean => id.startsWith('obs:');

const UPSERT = `INSERT INTO source_state (source_id, payload, fetched_at, ok_at, status, error, fail_count)
  VALUES (?1, ?2, ?3, ?3, 'ok', NULL, 0)
  ON CONFLICT(source_id) DO UPDATE SET payload = excluded.payload, fetched_at = excluded.fetched_at,
    ok_at = excluded.ok_at, status = 'ok', error = NULL, fail_count = 0`;

/** The stored obs:yt row (null when none or unreadable). One query. */
export async function readObsYt(db: D1Database): Promise<ObsYtRow | null> {
  const row = await db.prepare('SELECT payload FROM source_state WHERE source_id = ?1').bind(OBS_YT).first<{
    payload: string | null;
  }>();
  try {
    const v: unknown = row?.payload ? JSON.parse(row.payload) : null;
    return isObj(v) ? (v as ObsYtRow) : null;
  } catch {
    return null;
  }
}

/** obs:yt with the posted resorts replaced (each stamped now); resorts the post left out keep their entry. */
export function mergeObsYt(
  prev: ObsYtRow | null,
  posted: Partial<Record<YtChannel, ObsVideo[]>>,
  now: number,
): ObsYtRow {
  const out: ObsYtRow = { ...(prev ?? {}) };
  for (const [resort, videos] of Object.entries(posted) as [YtChannel, ObsVideo[]][]) {
    out[resort] = { observedAt: isoUtc(now), videos: videos.map(({ id, title }) => ({ id, title })) };
  }
  return out;
}

/** Upserts the given observation rows in one batch. */
export async function writeObsRows(db: D1Database, rows: Record<string, unknown>, now: number): Promise<void> {
  const stmt = db.prepare(UPSERT);
  const stmts = Object.entries(rows).map(([id, v]) => stmt.bind(id, JSON.stringify(v), now));
  if (stmts.length) await db.batch(stmts);
}
