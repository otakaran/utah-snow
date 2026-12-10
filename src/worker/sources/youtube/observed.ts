// Videos the resorts' own webcam pages embed (row obs:yt, posted daily by the watch: the Worker cannot read the
// Imperva-walled pages). A page video is a candidate for slot S when S is the first slot of the resort whose regex
// matches its title, no slot holds the id yet, and S is not live. The page is the trust anchor, so the video may come
// from any channel. Keyed: the candidates ride on the liveness videos.list call and a slot adopts one only when the
// API says it is live (liveness.ts). Keyless: a slot adopts each observed id once while it is not live, like a seed
// edit (`observed` remembers the id acted on). An observation older than 3 days is ignored.
import { isObj } from '../../../shared/json.ts';
import { obsFresh } from '../../../shared/observe.ts';
import type { YtState } from '../../../shared/types.ts';
import { API_ONLY, CHANNEL_IDS, ID_RE, matchSlot, setVideo } from './state.ts';

export const OBS_ROW = 'obs:yt';

export interface ObsCand {
  cam: string;
  id: string;
}

/** Adoption candidates from the obs:yt row, at most one per slot (page order). */
export function observedCandidates(st: YtState, row: unknown, now: number): ObsCand[] {
  if (!isObj(row)) return [];
  const held = new Set(Object.values(st.slots).map((s) => s.videoId));
  const out: ObsCand[] = [];
  for (const channel of CHANNEL_IDS) {
    const entry = row[channel];
    if (!isObj(entry) || !obsFresh(entry.observedAt, now) || !Array.isArray(entry.videos)) continue;
    for (const v of entry.videos) {
      if (!isObj(v) || typeof v.id !== 'string' || !ID_RE.test(v.id) || typeof v.title !== 'string') continue;
      const def = matchSlot(channel, v.title);
      const s = def ? st.slots[def.cam] : undefined;
      if (!def || !s || held.has(v.id) || s.status === 'live' || out.some((c) => c.cam === def.cam)) continue;
      out.push({ cam: def.cam, id: v.id });
      held.add(v.id); // one id posted under two resorts fills one slot
    }
  }
  return out;
}

/**
 * Keyless (or a keyed tick whose API call failed): each candidate's slot takes the observed id once (status unknown
 * until the ETag hints speak). An API_ONLY slot waits for the API, as it does for every other keyless signal.
 */
export function adoptKeyless(st: YtState, cands: readonly ObsCand[]): void {
  for (const c of cands) {
    const s = st.slots[c.cam];
    if (!s || s.observed === c.id || s.status === 'live' || API_ONLY.has(c.cam)) continue;
    setVideo(s, c.id, 'page');
    s.observed = c.id;
  }
}
