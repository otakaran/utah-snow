import { describe, expect, it } from 'vitest';
import { SLOTS } from '../../config/youtube.ts';
import { judge, pageHandles, planHeal, type Served } from './youtube.ts';

const A = 'cgVMhgI2Dht1tLyFW28p4r4uoCgka4wGNgL3npJ0';
const B = '85gYTybAhS5pjj2NpJ6n93R4VQwgn6aLdHWhpFDx';

const served = (cams: Record<string, [live: boolean, id: string | null]>): Served =>
  new Map(Object.entries(cams).map(([cam, [live, videoId]]) => [cam, { live, videoId }]));

describe('pageHandles', () => {
  it('reads embed URLs and click-to-play data-stream-id buttons, deduplicated', () => {
    const html = `<iframe src="https://camstreamer.com/embed/${A}"></iframe>
      <button data-stream-id="${B}">Play</button><button data-stream-id="${A}">Play</button>`;
    expect(pageHandles(html)).toEqual([A, B]);
  });
});

describe('judge (page video vs the live site)', () => {
  it('must heal: Summit Express moved to the second channel and the site sat on the dead id (2026-11-09)', () => {
    const site = served({ 'solitude-summit-express': [false, 'rUXoOLxKKX4'] });
    expect(judge(SLOTS.solitude, site, 'Yblyfl97Mhc', 'Summit Express Lift Line')).toEqual({
      kind: 'heal',
      cam: 'solitude-summit-express',
      text: 'solitude-summit-express: sent `Yblyfl97Mhc` "Summit Express Lift Line" (the site served `rUXoOLxKKX4`, not live)',
    });
  });

  it('must not report: discovery already followed Moonbeam Parking to its new id (issue #9), seeds are never read', () => {
    const site = served({ 'solitude-moonbeam-parking': [true, 'k5Lg7GsnMRs'] });
    expect(judge(SLOTS.solitude, site, 'k5Lg7GsnMRs', 'Moonbeam Parking Lot')).toEqual({ kind: 'ok' });
    // a served id is fine even while its stream is down, and whatever config seeds
    const down = served({ 'solitude-summit-express': [false, 'Yblyfl97Mhc'] });
    expect(judge(SLOTS.solitude, down, 'Yblyfl97Mhc', 'Summit Express Lift Line')).toEqual({ kind: 'ok' });
  });

  it('a page id for a slot the site serves live on another id is a note', () => {
    const site = served({ 'solitude-moonbeam-parking': [true, 'k5Lg7GsnMRs'] });
    const v = judge(SLOTS.solitude, site, 'jZ09h9qo-Vs', 'Moonbeam Parking Lot');
    expect(v).toMatchObject({ kind: 'note' });
    expect(v.kind === 'note' && v.text).toContain('serves solitude-moonbeam-parking live on `k5Lg7GsnMRs`');
  });

  it('a new upstream stream no slot matches is a note; so is a video without a title', () => {
    const site = served({});
    const v = judge(SLOTS.brighton, site, 'NewCam00001', 'Snake Creek Express');
    expect(v).toMatchObject({
      kind: 'note',
      text: expect.stringMatching(/^new upstream stream "Snake Creek Express"/),
    });
    expect(judge(SLOTS.brighton, site, 'NewCam00001', null)).toMatchObject({ kind: 'note' });
  });

  it('Brighton\'s new "Majestic Uphill" (issue #4) heals into its slot when the site has none live', () => {
    const v = judge(SLOTS.brighton, served({ 'brighton-majestic': [false, null] }), 'Y4jUF38n3gM', 'Majestic Uphill');
    expect(v).toMatchObject({ kind: 'heal', cam: 'brighton-majestic' });
  });
});

describe('planHeal', () => {
  const site = served({
    'solitude-summit-express': [false, 'rUXoOLxKKX4'],
    'solitude-eagle-express': [false, 'Held0000001'],
  });
  const summit = { id: 'Yblyfl97Mhc', title: 'Summit Express Lift Line', gone: false };

  it('a page id without a title (oEmbed 429/5xx) leaves the resort unjudged, so nothing is sent for it', () => {
    const plan = planHeal(SLOTS.solitude, site, [summit, { id: 'NoTitle0001', title: null, gone: false }]);
    expect(plan.unjudged).toBe(1);
    expect(planHeal(SLOTS.solitude, site, [summit]).unjudged).toBe(0);
  });

  it('an id the site already holds in another slot is never sent or reported healed', () => {
    const plan = planHeal(SLOTS.solitude, site, [{ id: 'Held0000001', title: 'Summit Express', gone: false }]);
    expect(plan).toEqual({ heal: [], healed: [], notes: [], unjudged: 0 });
  });
});
