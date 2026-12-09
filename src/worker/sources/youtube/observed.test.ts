import { describe, expect, it } from 'vitest';
import { DAY, isoUtc } from '../../../shared/time.ts';
import type { ObsYtRow, YtState } from '../../../shared/types.ts';
import type { FetchCtx } from '../types.ts';
import { youtube } from '../youtube.ts';
import type { ApiCall, VideoItem } from './data-api.ts';
import { applyLiveness } from './liveness.ts';
import { adoptKeyless, observedCandidates } from './observed.ts';
import { readState } from './state.ts';

const NOW = Date.parse('2026-12-09T15:20:00Z');
const SUMMIT = 'solitude-summit-express';
const PAGE_ID = 'PageCam0001'; // not a config seed, so no seed rule can put it in a slot
const FOREIGN = 'UCforeignChannel0000000'; // a channel config does not list for Solitude

const obs = (videos: { id: string; title: string }[], at = NOW - 2 * 3600_000): ObsYtRow => ({
  solitude: { observedAt: isoUtc(at), videos },
});
const summitPage = obs([{ id: PAGE_ID, title: 'Summit Express Lift Line' }]);
/** Production on 2026-11-09: the Summit Express slot sat on a dead id. */
function deadSummit(): YtState {
  const st = readState(null, NOW);
  Object.assign(st.slots[SUMMIT] ?? {}, { videoId: 'rUXoOLxKKX4', status: 'offline', source: 'api', apiAt: NOW });
  return st;
}
const liveItem = (id: string, title: string, channelId = FOREIGN): VideoItem => ({
  id,
  snippet: { channelId, title, liveBroadcastContent: 'live' },
  liveStreamingDetails: { actualStartTime: '2026-12-09T14:00:00Z' },
  status: { embeddable: true },
});
const call = (ids: string[], items: VideoItem[]): ApiCall => ({ status: 200, ids, items });

describe('observedCandidates', () => {
  it('a page video goes to the first slot its title matches, only while that slot is not live', () => {
    expect(observedCandidates(deadSummit(), summitPage, NOW)).toEqual([{ cam: SUMMIT, id: PAGE_ID }]);
    const live = deadSummit();
    Object.assign(live.slots[SUMMIT] ?? {}, { status: 'live' });
    expect(observedCandidates(live, summitPage, NOW)).toEqual([]);
  });

  it('wrong-slot and unknown titles, held ids and stale observations are ignored', () => {
    const st = deadSummit();
    // "Moonbeam Parking" matches the parking slot first, never the lift-line slot after it
    const moon = observedCandidates(st, obs([{ id: 'PageCam0002', title: 'Moonbeam Parking Lot' }]), NOW);
    expect(moon.map((c) => c.cam)).toEqual(['solitude-moonbeam-parking']);
    expect(observedCandidates(st, obs([{ id: 'PageCam0003', title: 'Village Plaza' }]), NOW)).toEqual([]);
    const held = st.slots['solitude-eagle-express']?.videoId as string; // already some slot's id
    expect(observedCandidates(st, obs([{ id: held, title: 'Summit Express' }]), NOW)).toEqual([]);
    expect(observedCandidates(st, obs([{ id: PAGE_ID, title: 'Summit' }], NOW - 3 * DAY - 1), NOW)).toEqual([]);
    expect(observedCandidates(st, null, NOW)).toEqual([]);
  });
});

describe('keyless adoption', () => {
  it('adopts an observed id once, never while live, and not again after moving on', () => {
    const st = deadSummit();
    adoptKeyless(st, observedCandidates(st, summitPage, NOW));
    expect(st.slots[SUMMIT]).toMatchObject({ videoId: PAGE_ID, status: 'unknown', source: 'page', observed: PAGE_ID });
    // the slot moved on (CamStreamer, API) and died: the same observation does not act again
    Object.assign(st.slots[SUMMIT] ?? {}, { videoId: 'Other000001', status: 'offline', source: 'api' });
    adoptKeyless(st, observedCandidates(st, summitPage, NOW));
    expect(st.slots[SUMMIT]?.videoId).toBe('Other000001');
    // a live slot is never touched
    const live = deadSummit();
    Object.assign(live.slots[SUMMIT] ?? {}, { status: 'live' });
    adoptKeyless(live, [{ cam: SUMMIT, id: PAGE_ID }]);
    expect(live.slots[SUMMIT]?.videoId).toBe('rUXoOLxKKX4');
  });
});

describe('keyed adoption (liveness call)', () => {
  it('adopts a page video the API calls live from any channel, and keeps it live on the next tick', () => {
    const st = deadSummit();
    const cands = observedCandidates(st, summitPage, NOW);
    const item = liveItem(PAGE_ID, 'Summit Express Lift Line');
    applyLiveness(st, call(['rUXoOLxKKX4', PAGE_ID], [item]), [], NOW, cands);
    expect(st.slots[SUMMIT]).toMatchObject({ videoId: PAGE_ID, status: 'live', source: 'api', observed: PAGE_ID });
    // next tick: the slot's own id is re-checked; the page's trust waives the channel rule
    applyLiveness(st, call([PAGE_ID], [item]), [], NOW + 20 * 60_000, observedCandidates(st, summitPage, NOW));
    expect(st.slots[SUMMIT]).toMatchObject({ videoId: PAGE_ID, status: 'live' });
  });

  it('does not adopt a page video the API does not call live', () => {
    const st = deadSummit();
    const ended = {
      ...liveItem(PAGE_ID, 'Summit Express'),
      snippet: { title: 'Summit', liveBroadcastContent: 'none' },
    };
    applyLiveness(st, call([PAGE_ID], [ended]), [], NOW, observedCandidates(st, summitPage, NOW));
    expect(st.slots[SUMMIT]?.videoId).toBe('rUXoOLxKKX4');
  });
});

describe('youtube job wiring', () => {
  it('reads obs:yt, and fetch and parse adopt the same page id (keyless, lite slot)', async () => {
    const answer = { status: 404, headers: new Headers(), data: null, bytes: 0, blocked: false, wallMs: 0 };
    const fx = Object.assign(async (url: string) => ({ ...answer, url }), { remaining: () => 40, used: () => 0 });
    const prev = { 'yt:state': deadSummit(), 'obs:yt': summitPage };
    const keyed = { yt: false, udot: false };
    const ctx = { fetch: fx, now: NOW, slot: 11, morning: false, keyed, secrets: {}, prev } as unknown as FetchCtx;
    const raw = await youtube.fetch(ctx);
    expect(raw.obs).toEqual([{ cam: SUMMIT, id: PAGE_ID }]);
    const st = youtube.parse(raw, { now: NOW, prev }).rows['yt:state'] as YtState;
    expect(st.slots[SUMMIT]).toMatchObject({ videoId: PAGE_ID, observed: PAGE_ID });
    expect(youtube.reads).toEqual(['obs:yt']);
  });
});
