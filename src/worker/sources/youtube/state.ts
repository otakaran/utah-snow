// Pure helpers shared by the youtube job's steps (spec §6.1); the yt:state row type is in src/shared/types/youtube.ts.
import { CHANNELS, type YtChannel as ChannelDef, SLOTS, type YtSlot } from '../../../../config/youtube.ts';
import { isObj } from '../../../shared/json.ts';
import { HOUR } from '../../../shared/time.ts';
import type { YtChannel, YtSlotState, YtSource, YtState, YtUnmapped } from '../../../shared/types.ts';

export interface SlotDef extends YtSlot {
  channel: YtChannel;
}

export const API_FRESH_MS = HOUR; // an API status older than this decays to unknown
export const ETAG_FRESH_MS = 4 * HOUR; // an ETag hint younger than this still applies
const SEEN_TTL_MS = 30 * 24 * HOUR;
const UNMAPPED_MAX = 20;
export const ID_RE = /^[A-Za-z0-9_-]{11}$/;
/** Never promoted to live without an API LIVE result (§6.1 C: off-season its handle points at a dead video). */
export const API_ONLY: ReadonlySet<string> = new Set(['deer-valley-ontario-snowstake-live']);

export const CHANNEL_IDS = Object.keys(CHANNELS) as YtChannel[];
export const SLOT_DEFS: readonly SlotDef[] = CHANNEL_IDS.flatMap((channel) =>
  (SLOTS[channel] as readonly YtSlot[]).map((s) => ({ ...s, channel })),
);
/** The channel ids a resort's streams may come from: its own, plus the ones config lists under `also`. */
export const channelIds = (channel: YtChannel): readonly string[] => {
  const def: ChannelDef = CHANNELS[channel];
  return [def.channelId, ...(def.also ?? [])];
};
/** An uploads playlist discovery lists: each resort's own, plus one per `also` channel ('UC…' -> 'UU…'). */
export interface Playlist {
  channel: YtChannel;
  uploads: string;
}
export const PLAYLISTS: readonly Playlist[] = CHANNEL_IDS.flatMap((channel) => [
  { channel, uploads: CHANNELS[channel].uploads },
  ...channelIds(channel)
    .slice(1)
    .map((id) => ({ channel, uploads: `UU${id.slice(2)}` })),
]);
export const DEF_BY_CAM: ReadonlyMap<string, SlotDef> = new Map(SLOT_DEFS.map((d) => [d.cam, d]));
export const CS_DEFS = SLOT_DEFS.filter((d) => d.camstreamer);

/** First slot of the channel whose regex matches the title (the config order is the priority). */
export function matchSlot(channel: YtChannel, title: string): SlotDef | undefined {
  return SLOT_DEFS.find((d) => d.channel === channel && d.re.test(title));
}

export function initSlot(def: SlotDef): YtSlotState {
  return {
    videoId: def.seed ?? null,
    status: def.seed ? 'unknown' : 'offline',
    title: null,
    actualStartTime: null,
    thumbKind: 'live',
    maxres: null,
    maxresAt: null,
    lastLiveAt: null,
    deadSince: null,
    apiAt: null,
    source: 'seed',
    etag: null,
    etagAt: null,
    csMisses: 0,
    seed: def.seed ?? null,
    observed: null,
  };
}

/** Points a slot at a new video (or none): everything tied to the old ID resets. */
export function setVideo(s: YtSlotState, id: string | null, source: YtSource): void {
  Object.assign(s, {
    videoId: id,
    status: 'unknown',
    title: null,
    actualStartTime: null,
    thumbKind: 'live',
    maxres: null,
    maxresAt: null,
    source,
    etag: null,
    etagAt: null,
    csMisses: 0,
  });
}

const STATUSES = new Set(['live', 'offline', 'unknown']);

function isSlotState(v: unknown): v is YtSlotState {
  return (
    isObj(v) &&
    (v.videoId === null || (typeof v.videoId === 'string' && ID_RE.test(v.videoId))) &&
    STATUSES.has(v.status as string)
  );
}

/**
 * A config seed the slot does not hold replaces it: at once while the slot still came from a seed, and for a slot
 * that has moved on (API, CamStreamer, ETag) once per seed edit and only while it is not live. That is how a stream
 * that discovery cannot find reaches its slot (Solitude's Summit Express moved to a second channel on 2026-11-09
 * and the slot sat on a dead ID). `seed` remembers the seed last looked at, so one edit resets a slot once.
 */
function reseeded(p: YtSlotState, def: SlotDef): boolean {
  const seed = def.seed ?? null;
  if (seed === null || p.videoId === seed) return false;
  return p.source === 'seed' || (p.seed !== seed && p.status !== 'live');
}

/** Working copy of the last-good row (or a fresh one from the config seeds), aligned with today's slot list. */
export function readState(row: unknown, now: number): YtState {
  const prev = isObj(row) && row.v === 1 && isObj(row.slots) ? (structuredClone(row) as unknown as YtState) : null;
  const slots: Record<string, YtSlotState> = {};
  for (const def of SLOT_DEFS) {
    const p = prev?.slots[def.cam];
    const fresh = initSlot(def);
    slots[def.cam] = isSlotState(p) && !reseeded(p, def) ? { ...fresh, ...p, seed: fresh.seed } : fresh;
  }
  return {
    v: 1,
    mode: 'keyless',
    at: now,
    slots,
    seen: isObj(prev?.seen) ? prev.seen : {},
    unmapped: Array.isArray(prev?.unmapped) ? prev.unmapped : [],
    lastDiscovery: isObj(prev?.lastDiscovery) ? prev.lastDiscovery : {},
    retries: isObj(prev?.retries) ? prev.retries : {},
    etagCursor: typeof prev?.etagCursor === 'number' && prev.etagCursor >= 0 ? prev.etagCursor : 0,
    unitsTick: 0,
  };
}

const apiFresh = (s: YtSlotState, now: number) =>
  s.source === 'api' && s.apiAt !== null && now - s.apiAt <= API_FRESH_MS;
const etagFresh = (s: YtSlotState, now: number) =>
  s.source === 'etag' && s.etagAt !== null && now - s.etagAt < ETAG_FRESH_MS;

/** True when a fresh API classification outranks keyless hints for this slot. */
export const apiOutranks = apiFresh;

/** §6.1 C: stale API/ETag statuses decay to unknown; seen and unmapped are pruned. */
export function settle(st: YtState, now: number): void {
  for (const s of Object.values(st.slots)) {
    if (s.videoId === null || s.status === 'unknown') continue;
    if (s.source === 'api' && !apiFresh(s, now)) s.status = 'unknown';
    if (s.source === 'etag' && !etagFresh(s, now)) s.status = 'unknown';
  }
  for (const [id, e] of Object.entries(st.seen)) {
    if (!isObj(e) || typeof e.checkedAt !== 'number' || now - e.checkedAt > SEEN_TTL_MS) delete st.seen[id];
  }
  const assigned = new Set(Object.values(st.slots).map((s) => s.videoId));
  const kept = new Map<string, YtUnmapped>();
  for (const u of st.unmapped) {
    if (isObj(u) && st.seen[u.videoId]?.live && !assigned.has(u.videoId)) kept.set(u.videoId, u);
  }
  st.unmapped = [...kept.values()].slice(-UNMAPPED_MAX);
}
