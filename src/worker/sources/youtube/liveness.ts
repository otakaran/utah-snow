// §6.1 B/D state transitions for Data API answers (pure). LIVE(id) = the item exists, liveBroadcastContent is
// 'live', there is no actualEndTime, embeddable is not false and the channel is one of the resort's (state.ts
// channelIds). Live titles are re-matched against the ordered slot regexes, so a re-pointed stream moves to its
// proper slot.
import { isoToMs } from '../../../shared/time.ts';
import type { YtChannel, YtSlotState, YtState } from '../../../shared/types.ts';
import { type CsHit, csCandidate } from './camstreamer.ts';
import type { ApiCall, DiscoveryRun, VideoItem } from './data-api.ts';
import type { ObsCand } from './observed.ts';
import { channelIds, DEF_BY_CAM, matchSlot, SLOT_DEFS, type SlotDef, setVideo } from './state.ts';

const DEATH_RETRIES = 3; // the immediate run plus the next 2 youtube ticks

/** `anyChannel`: the resort's own page vouched for the video (observed.ts), so its channel is not checked. */
export function isLive(it: VideoItem | undefined, channel: YtChannel, anyChannel = false): it is VideoItem {
  return (
    it !== undefined &&
    it.snippet?.liveBroadcastContent === 'live' &&
    !it.liveStreamingDetails?.actualEndTime &&
    it.status?.embeddable !== false &&
    (anyChannel || channelIds(channel).includes(it.snippet?.channelId ?? ''))
  );
}

const titleOf = (it: VideoItem | undefined) => it?.snippet?.title ?? '';

function setLive(s: YtSlotState, it: VideoItem, now: number): void {
  s.status = 'live';
  s.title = titleOf(it);
  s.actualStartTime = it.liveStreamingDetails?.actualStartTime ?? null;
  s.lastLiveAt = now;
  s.deadSince = null;
  s.apiAt = now;
  s.source = 'api';
}

function setDead(s: YtSlotState, now: number): void {
  s.status = 'offline';
  s.apiAt = now;
  s.source = 'api';
}

/** Puts a LIVE item into a slot: dead or unfilled slots take it; a live slot keeps the newer actualStartTime. */
export function offerLive(st: YtState, def: SlotDef, it: VideoItem, now: number): void {
  const s = st.slots[def.cam];
  if (!s) return;
  if (s.videoId !== it.id) {
    if (s.status === 'live' && s.videoId !== null) {
      const cur = isoToMs(s.actualStartTime) ?? 0;
      const cand = isoToMs(it.liveStreamingDetails?.actualStartTime) ?? 0;
      if (cand <= cur) return; // conflict: the newer stream wins
    }
    setVideo(s, it.id, 'api');
  }
  setLive(s, it, now);
}

const liveMap = (st: YtState) => new Map(Object.entries(st.slots).map(([cam, s]) => [cam, s.status === 'live']));

/** Slots that went from live to dead this tick: deadSince, and discovery retries for their channel. */
function markDeaths(st: YtState, wasLive: Map<string, boolean>, now: number): void {
  for (const def of SLOT_DEFS) {
    const s = st.slots[def.cam];
    if (s && wasLive.get(def.cam) && s.status !== 'live') {
      s.deadSince = now;
      st.retries[def.channel] = DEATH_RETRIES;
    }
  }
}

function remember(st: YtState, id: string, channel: YtChannel, it: VideoItem | undefined, now: number): void {
  st.seen[id] = { channel, title: titleOf(it), live: isLive(it, channel), checkedAt: now };
}

/** Applies the per-tick videos.list answer (call.items must be non-null); `obs`: page-observed candidates. */
export function applyLiveness(
  st: YtState,
  call: ApiCall,
  hits: readonly CsHit[],
  now: number,
  obs: readonly ObsCand[] = [],
): void {
  const byId = new Map((call.items ?? []).map((it) => [it.id, it]));
  const wasLive = liveMap(st);
  const chanOf = new Map<string, YtChannel>();
  for (const def of SLOT_DEFS) {
    const id = st.slots[def.cam]?.videoId;
    if (id) chanOf.set(id, def.channel);
  }
  const candidates: [SlotDef, string][] = [];
  for (const h of hits) {
    const def = DEF_BY_CAM.get(h.cam);
    const id = csCandidate(h);
    if (!def || !id) continue;
    if (!chanOf.has(id)) chanOf.set(id, def.channel);
    candidates.push([def, id]);
  }
  for (const c of obs) {
    const def = DEF_BY_CAM.get(c.cam);
    if (def && !chanOf.has(c.id)) chanOf.set(c.id, def.channel);
  }
  for (const id of call.ids) {
    const ch = chanOf.get(id);
    if (ch) remember(st, id, ch, byId.get(id), now);
  }

  const moves: [SlotDef, VideoItem, boolean][] = [];
  for (const def of SLOT_DEFS) {
    const s = st.slots[def.cam];
    if (!s?.videoId || !call.ids.includes(s.videoId)) continue;
    const it = byId.get(s.videoId);
    const trusted = s.observed === s.videoId;
    if (!isLive(it, def.channel, trusted)) {
      setDead(s, now);
      continue;
    }
    const target = matchSlot(def.channel, titleOf(it));
    if (target && target.cam !== def.cam) {
      moves.push([target, it, trusted]); // this slot's ID is another camera's stream
      setVideo(s, null, 'api');
      setDead(s, now);
    } else setLive(s, it, now);
  }
  for (const [def, it, trusted] of moves) {
    offerLive(st, def, it, now);
    const s = st.slots[def.cam];
    if (trusted && s?.videoId === it.id) s.observed = it.id; // the page's trust moves with the video
  }
  for (const [def, id] of candidates) {
    const it = byId.get(id);
    if (st.slots[def.cam]?.videoId === id || !isLive(it, def.channel)) continue;
    const target = matchSlot(def.channel, titleOf(it)); // accepted only when the title matches a slot
    if (target) offerLive(st, target, it, now);
  }
  for (const c of obs) {
    const def = DEF_BY_CAM.get(c.cam);
    const s = st.slots[c.cam];
    const it = byId.get(c.id);
    if (!def || !s || s.status === 'live' || s.videoId === c.id || !isLive(it, def.channel, true)) continue;
    // The API's current title must still pick this slot: a title that now belongs to another slot would move the
    // video there next tick, be refused if that slot is live on a newer stream, and come back here: a flap.
    if (matchSlot(def.channel, titleOf(it))?.cam !== def.cam) continue;
    offerLive(st, def, it, now); // the page is the trust anchor: whatever its channel
    s.observed = c.id;
  }
  markDeaths(st, wasLive, now);
}

/**
 * Applies discovery runs: new LIVE uploads fill their first-matching slot, others land in `unmapped`. A run of an
 * `also` playlist counts as its resort's (isLive accepts every channel of the resort).
 */
export function applyDiscovery(st: YtState, runs: readonly DiscoveryRun[], now: number): void {
  const counted = new Set<YtChannel>(); // a channel with an `also` playlist spends one retry per tick, not two
  for (const run of runs) {
    if (run.playlist.ids === null) continue; // failed: retries stay for the next tick
    st.lastDiscovery[run.channel] = now;
    const left = st.retries[run.channel] ?? 0;
    if (left > 0 && !counted.has(run.channel)) st.retries[run.channel] = left - 1;
    counted.add(run.channel);
    if (!run.videos?.items) continue;
    const byId = new Map(run.videos.items.map((it) => [it.id, it]));
    for (const id of run.videos.ids) {
      const it = byId.get(id);
      remember(st, id, run.channel, it, now);
      if (!isLive(it, run.channel)) continue;
      const def = matchSlot(run.channel, titleOf(it));
      if (def) offerLive(st, def, it, now);
      else if (!st.unmapped.some((u) => u.videoId === id)) {
        st.unmapped.push({ videoId: id, channel: run.channel, title: titleOf(it) });
      }
    }
  }
}
