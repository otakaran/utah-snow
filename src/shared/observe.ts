// Observations of pages the Worker cannot read (types/observe.ts): the strict gate POST /api/debug/observe applies
// (the watch script runs it too before posting), and the rule that an observation counts only while it is fresh.
// When it is missing or stale the config and the runtime rules apply, as if nothing had been observed. Pure.
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { CHANNELS } from '../../config/youtube.ts';
import { isObj } from './json.ts';
import { DAY, isoToMs, localDate } from './time.ts';
import type { DvSoldOutObs, Observation, WatchStatus } from './types.ts';

export const OBS_FRESH_MS = 3 * DAY; // an observation older than this is ignored (the watch runs daily)
export const OBS_MAX_BYTES = 16 * 1024;
export const OBS_LIMITS = { videos: 40, title: 200, spans: 20, sites: 20, site: 40 } as const;
const YT_ID_RE = /^[A-Za-z0-9_-]{11}$/;
const SPAN_RE = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/;
const WATCH: ReadonlySet<string> = new Set<WatchStatus>(['ok', 'healed', 'note', 'unreachable', 'needs-code']);

/** True while `observedAt` (ISO) is at most OBS_FRESH_MS old and not in the future. */
export function obsFresh(observedAt: unknown, nowMs: number): boolean {
  const at = typeof observedAt === 'string' ? isoToMs(observedAt) : null;
  return at !== null && nowMs - at <= OBS_FRESH_MS && at - nowMs <= DAY;
}

const isDate = (s: string): boolean => isoToMs(`${s}T12:00:00Z`) !== null;

/** 'YYYY-MM-DD..YYYY-MM-DD' with real dates and start <= end. */
export function isSpan(v: unknown): v is string {
  const m = typeof v === 'string' ? SPAN_RE.exec(v) : null;
  return !!m && isDate(m[1] ?? '') && isDate(m[2] ?? '') && (m[1] ?? '') <= (m[2] ?? '');
}

function ytError(yt: unknown): string | null {
  if (!isObj(yt)) return 'yt must be an object';
  for (const [resort, list] of Object.entries(yt)) {
    if (!Object.hasOwn(CHANNELS, resort)) return `yt.${resort}: not a YouTube resort`;
    if (!Array.isArray(list) || list.length > OBS_LIMITS.videos) return `yt.${resort}: <= ${OBS_LIMITS.videos} videos`;
    for (const v of list) {
      if (!isObj(v) || typeof v.id !== 'string' || !YT_ID_RE.test(v.id)) return `yt.${resort}: bad video id`;
      if (typeof v.title !== 'string' || v.title.length > OBS_LIMITS.title) return `yt.${resort}: bad title`;
    }
  }
  return null;
}

function watchError(watch: unknown): string | null {
  if (!isObj(watch)) return 'watch must be an object';
  const sites = Object.entries(watch);
  if (sites.length > OBS_LIMITS.sites) return `watch: <= ${OBS_LIMITS.sites} sites`;
  for (const [site, status] of sites) {
    if (site.length === 0 || site.length > OBS_LIMITS.site) return `watch: site names are 1-${OBS_LIMITS.site} chars`;
    if (typeof status !== 'string' || !WATCH.has(status)) return `watch.${site}: bad status`;
  }
  return null;
}

/** null when `body` is a valid Observation, else why not. Unknown keys are rejected too. */
export function observationError(body: unknown): string | null {
  if (!isObj(body) || body.v !== 1) return 'v must be 1';
  const extra = Object.keys(body).filter((k) => !['v', 'yt', 'dvSoldOut', 'watch'].includes(k));
  if (extra.length) return `unknown field ${extra[0]}`;
  if (body.yt !== undefined) {
    const e = ytError(body.yt);
    if (e) return e;
  }
  if (body.dvSoldOut !== undefined) {
    const spans = body.dvSoldOut;
    if (!Array.isArray(spans) || spans.length > OBS_LIMITS.spans) return `dvSoldOut: <= ${OBS_LIMITS.spans} spans`;
    if (!spans.every(isSpan)) return 'dvSoldOut: spans are YYYY-MM-DD..YYYY-MM-DD, start <= end';
  }
  return body.watch === undefined ? null : watchError(body.watch);
}

export const isObservation = (v: unknown): v is Observation => observationError(v) === null;

/** Deer Valley's sold-out dates in force and the Denver date they were read. */
export interface SoldOut {
  spans: readonly string[];
  asOf: string; // 'YYYY-MM-DD'
  observed: boolean; // from the watch's observation, not config
}

/**
 * The observed spans while the observation is fresh (an empty list then means none are sold out), else config
 * `LIFT_RESERVATION['deer-valley'].soldOut`. Every reader of the sold-out dates goes through this.
 */
export function soldOutInForce(obs: DvSoldOutObs | null | undefined, nowMs: number): SoldOut {
  if (obs && Array.isArray(obs.spans) && obsFresh(obs.observedAt, nowMs)) {
    const at = isoToMs(obs.observedAt) as number;
    return { spans: obs.spans.filter(isSpan), asOf: localDate(at), observed: true };
  }
  const dv = LIFT_RESERVATION['deer-valley'];
  return { spans: dv.soldOut, asOf: dv.soldOutAsOf, observed: false };
}
