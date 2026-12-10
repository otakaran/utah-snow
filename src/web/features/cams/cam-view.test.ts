import { describe, expect, it } from 'vitest';
import { RESORT_CAMS, UDOT_CAMS } from '../../../../config/cams/index.ts';
import { isoUtc as iso, MIN } from '../../../shared/time.ts';
import type { CamDef } from '../../../shared/types.ts';
import type { CamApiState } from '../../data/cams.ts';
import {
  ageLabel,
  CAM_BY_ID,
  galleryOrder,
  leadCam,
  pictureDown,
  shownCam,
  stakeEveryS,
  stillUrl,
  visibleCams,
} from './cam-view.ts';

const NOW = Date.parse('2027-01-05T13:30:00Z');
const LIVE = 'deer-valley-ontario-snowstake-live';
const STILL = 'deer-valley-ontario-snowstake-still';
const DV: readonly CamDef[] = RESORT_CAMS['deer-valley'];

const state = (id: string, over: Partial<CamApiState> = {}): CamApiState => ({
  id,
  status: 'ok',
  online: null,
  asOf: null,
  still: { card: '', detail: '', wall: '' },
  live: null,
  timelapse: { provider: 'none', available: false },
  ...over,
});
const ids = (cams: readonly CamDef[]): string[] => cams.map((d) => d.id);

describe('visibleCams', () => {
  it('DV: a live stake slot with no stream falls back to its -still twin, which shows as one tile', () => {
    const states = new Map([[LIVE, state(LIVE, { status: 'offline', online: false })]]);
    const shown = ids(visibleCams(DV, states, 'detail', NOW));
    expect(shown.filter((id) => id.includes('ontario'))).toEqual([STILL]);
    expect(new Set(shown).size).toBe(shown.length);
  });

  it('offline-gated UDOT cams show only once /api/cams reports them online', () => {
    const gated = UDOT_CAMS.filter((d: CamDef) => d.offlineGated);
    expect(gated.length).toBeGreaterThan(0);
    expect(visibleCams(gated, new Map(), 'detail', NOW)).toEqual([]);
    const online = new Map(gated.map((d) => [d.id, state(d.id, { online: true })]));
    expect(ids(visibleCams(gated, online, 'detail', NOW))).toEqual(ids(gated));
  });
});

describe('leadCam', () => {
  it('leads with the first shown stake, else the given hero cam, else none', () => {
    const [stake, other] = [DV.find((d) => d.id === STILL), DV.find((d) => !d.isStake)];
    if (!stake || !other) throw new Error('fixture');
    expect(leadCam([other, stake], other.id)).toBe(stake);
    expect(leadCam([other], other.id)).toBe(other);
    expect(leadCam([other], 'nope')).toBeNull();
  });
});

describe('pictureDown (the wall leaves such tiles out)', () => {
  it('is an offline cam with no healthy fallback, not a live slot showing its healthy twin', () => {
    const live = CAM_BY_ID.get(LIVE);
    const superior = CAM_BY_ID.get('alta-mount-superior');
    if (!live || !superior) throw new Error('fixture');
    const off = state('x', { status: 'offline', online: false });
    const states = new Map([
      [LIVE, { ...off, id: LIVE }],
      [superior.id, { ...off, id: superior.id }],
    ]);
    expect(pictureDown(superior, states, NOW)).toBe(true);
    expect(pictureDown(live, states, NOW)).toBe(false);
    expect(pictureDown(superior, new Map([[superior.id, state(superior.id, { status: 'stale' })]]), NOW)).toBe(false);
  });
});

describe('galleryOrder', () => {
  const cam = (id: string) => ({ id }) as CamDef;
  const [a, b, c, d] = [cam('a'), cam('b'), cam('c'), cam('d')];
  const pic = (x: CamDef) => x !== a && x !== c;
  it('puts tiles without a picture last and never leads with one (Brighton led with No preview)', () => {
    expect(galleryOrder([a, b, c, d], null, pic)).toEqual({ ordered: [b, d, a, c], lead: null });
    expect(galleryOrder([a, b, c, d], a, pic)).toEqual({ ordered: [b, d, a, c], lead: b });
    expect(galleryOrder([a, b, c, d], d, pic)).toEqual({ ordered: [d, b, a, c], lead: d });
  });
});

describe('ageLabel', () => {
  const superior = RESORT_CAMS.alta.find((d) => d.id === 'alta-mount-superior');
  const peak = RESORT_CAMS.snowbird.find((d) => d.kind === 'roundshot');
  if (!superior || !peak) throw new Error('fixture');

  it('a cam that passed its last probe shows the bound of the picture just loaded, not the probe time', () => {
    const passed = state(superior.id, { asOf: iso(NOW - 56 * MIN), checkedAt: iso(NOW - 55 * MIN) });
    expect(ageLabel(superior, passed, 'https://x/Superior.jpg', NOW - MIN, NOW)).toMatch(/^≤ \d+ min ago$/);
    expect(ageLabel(superior, passed, 'https://x/Superior.jpg', null, NOW)).toBe('loading…');
    expect(ageLabel(superior, passed, 'https://x/Superior.jpg', null, NOW, true)).toBe('picture did not load');
  });

  it('a stale cam and a Roundshot at night show the real age of their picture', () => {
    const stale = state(superior.id, { status: 'stale', asOf: iso(NOW - 180 * MIN), checkedAt: iso(NOW - 5 * MIN) });
    expect(ageLabel(superior, stale, null, NOW - MIN, NOW)).toBe('3 h ago');
    const night = state(peak.id, { status: 'ok', asOf: iso(NOW - 240 * MIN), checkedAt: iso(NOW - 5 * MIN) });
    expect(ageLabel(peak, night, null, NOW - MIN, NOW)).toBe('4 h ago');
    const archived = state('alta-collins-stake', { asOf: iso(NOW - 6 * MIN) }); // no checkedAt: the frame's time
    expect(ageLabel(superior, archived, null, NOW - MIN, NOW)).toBe('6 min ago');
  });

  // 2026-12-07: Snowbird Little Cloud (HDRelay, offline, asOf null) captioned "just now" over a 7.5 h old frame.
  it('an offline cam shows the age of its picture when known, else says it is unknown, never its load time', () => {
    const cloud = CAM_BY_ID.get('snowbird-little-cloud');
    if (!cloud) throw new Error('fixture');
    const url = 'https://b15.hdrelay.com/snapshot?t=1';
    const offline = state(cloud.id, { status: 'offline', online: false });
    expect(ageLabel(cloud, offline, url, NOW, NOW)).toBe('age unknown');
    const known = state(cloud.id, { status: 'offline', online: false, asOf: iso(NOW - 450 * MIN) });
    expect(ageLabel(cloud, known, url, NOW, NOW)).toBe('7 h ago');
  });

  // 2026-12-09: Brighton Parking Lot (live, still '' behind a static poster) said "—".
  it('a live YouTube cam without a picture says why in words', () => {
    const lot = CAM_BY_ID.get('brighton-parking-lot');
    if (!lot) throw new Error('fixture');
    const none = { card: '', detail: '', wall: '' };
    expect(ageLabel(lot, state(lot.id, { status: 'live', online: true, still: none }), null, null, NOW)).toBe(
      'live stream only',
    );
  });
});

// 2026-12-07: in data saver the 458 KB Alta stake still was downloaded again every 2 min.
describe('stakeEveryS', () => {
  it('refreshes the stake row every 10 min in data saver, else at the cam cadence', () => {
    const alta = CAM_BY_ID.get('alta-collins-stake');
    if (!alta) throw new Error('fixture');
    expect(stakeEveryS(alta, true)).toBe(600);
    expect(stakeEveryS(alta, false)).toBe(alta.refreshS);
    const skiUtah = CAM_BY_ID.get('solitude-snowstake-still'); // 900 s: the saver never refreshes it more often
    if (!skiUtah) throw new Error('fixture');
    expect(stakeEveryS(skiUtah, true)).toBe(900);
  });
});

describe('a YouTube cam the Worker sent no still for', () => {
  const SOLITUDE: readonly CamDef[] = RESORT_CAMS.solitude;
  const summit = SOLITUDE.find((d) => d.id === 'solitude-summit-express');
  if (!summit) throw new Error('fixture');
  const live = { type: 'youtube', videoId: '5ZNLOc1thIc' } as const;
  // 2026-11-15: an offline stream still loaded i.ytimg's grey 404 placeholder under "≤ 5 min ago"
  const offline = state(summit.id, { status: 'offline', online: false, live });

  it('has no picture (config is not asked to rebuild the URL), words for an age, and keeps its tile', () => {
    expect(stillUrl(summit, offline, 'card', NOW)).toBeNull();
    expect(stillUrl(summit, offline, 'detail', NOW)).toBeNull();
    expect(ageLabel(summit, offline, null, null, NOW)).toBe('offline, no picture');
    const states = new Map([[summit.id, offline]]);
    expect(shownCam(summit, states, NOW)).toBe(summit);
    expect(ids(visibleCams(SOLITUDE, states, 'detail', NOW))).toContain(summit.id);
  });

  it('before /api/cams answers, and for a cam whose still is not a YouTube thumbnail, config still gives the URL', () => {
    expect(stillUrl(summit, undefined, 'card', NOW)).toMatch(
      /^https:\/\/i\.ytimg\.com\/vi\/[\w-]{11}\/mqdefault_live\.jpg/,
    );
    const withStill = state(summit.id, {
      status: 'live',
      live,
      still: { card: 'https://i.ytimg.com/vi/5ZNLOc1thIc/mqdefault_live.jpg?t={m5}', detail: '', wall: '' },
    });
    expect(stillUrl(summit, withStill, 'card', NOW)).toContain('/5ZNLOc1thIc/mqdefault_live.jpg?t=');
    const superior = RESORT_CAMS.alta.find((d) => d.id === 'alta-mount-superior');
    if (!superior) throw new Error('fixture');
    expect(stillUrl(superior, state(superior.id), 'card', NOW)).toContain('Superior.jpg'); // '' from the test helper
  });
});
