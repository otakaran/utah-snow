// POST /api/debug/observe: the daily watch (scripts/drift-check.ts --heal) reports what it read on pages the Worker
// cannot (Imperva, or no adapter): YouTube ids on the resorts' webcam pages, Deer Valley's sold-out banner, and a
// status per watched site. Gate: the probe route's (X-Probe-Key = PROBE_KEY, constant-time; else the unknown-route
// 404). The body (<= 16 KB, shared/observe.ts) is checked strictly: any violation is a 422 and nothing is stored.
// A field the body leaves out keeps its stored row; `yt` replaces only the resorts it names. no-store.
import { tryJson } from '../../shared/json.ts';
import { OBS_MAX_BYTES, observationError } from '../../shared/observe.ts';
import { isoUtc } from '../../shared/time.ts';
import type { DvSoldOutObs, Observation, WatchObs } from '../../shared/types.ts';
import { json, notFound } from '../http.ts';
import { safeEqual } from '../lib/hash.ts';
import { mergeObsYt, OBS_DV_SOLD_OUT, OBS_WATCH, OBS_YT, readObsYt, writeObsRows } from '../store/observations.ts';
import { invalid, readCapped } from './post-guard.ts';

export function makeDebugObserve(clock: () => number = () => Date.now()) {
  return async (req: Request, env: Env): Promise<Response> => {
    if (!safeEqual(req.headers.get('X-Probe-Key'), env.PROBE_KEY)) return notFound();
    const text = await readCapped(req, OBS_MAX_BYTES);
    if (text === null) return invalid('too-large', `the body is over ${OBS_MAX_BYTES} bytes`);
    const body = tryJson(text);
    const error = observationError(body);
    if (error) return invalid('observation', error);
    const obs = body as Observation;
    const now = clock();
    const rows: Record<string, unknown> = {};
    if (obs.yt) rows[OBS_YT] = mergeObsYt(await readObsYt(env.DB), obs.yt, now);
    if (obs.dvSoldOut) rows[OBS_DV_SOLD_OUT] = { observedAt: isoUtc(now), spans: obs.dvSoldOut } satisfies DvSoldOutObs;
    if (obs.watch) rows[OBS_WATCH] = { observedAt: isoUtc(now), sites: obs.watch } satisfies WatchObs;
    await writeObsRows(env.DB, rows, now);
    return json({ ok: true, stored: Object.keys(rows) });
  };
}

export const debugObserve = makeDebugObserve();
