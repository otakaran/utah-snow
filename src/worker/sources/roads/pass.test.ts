// One rule for posts, signs and events: text that names a seasonal pass (Guardsman, Empire Pass, Marsac) and no
// corridor road of its own never bears corridor state; corridors still match on the whole post, headings included.
import { describe, expect, it } from 'vitest';
import inseason0105 from '../fixtures/roads/20260105-inseason.json?raw';
import { classifyPost } from './classify.ts';
import { signSignal } from './signs.ts';
import { trafficFor } from './traffic.ts';

const CC = 'https://cottonwoodcanyons.udot.utah.gov';
const WB = 'https://wasatchback.udot.utah.gov';
const facts = (html: string, site: string) => {
  const f = classifyPost({ id: 1, date_gmt: '2026-12-28T13:00:00', link: '', content: { rendered: html } }, site);
  if (!f) throw new Error('post did not classify');
  return { corridors: f.corridors, state: f.state, traction: f.traction };
};
const sign = (advisory: string, corridor: 'bcc' | 'parleys') =>
  signSignal({ id: '1', name: '', lines: [], travel: [], advisory, at: null }, corridor)?.state;

describe('seasonal passes: posts', () => {
  it('a route heading keeps the corridor; only the pass sentence is dropped', () => {
    const lcc =
      '<p>🚨SR-210 UPDATE🚨</p><p>Avalanche mitigation: the road is CLOSED from 7 to 9 AM.</p><p>Guardsman Pass remains closed.</p>';
    expect(facts(lcc, CC)).toMatchObject({ corridors: ['lcc'], state: 'closed' });
    const both =
      '<p>👋 SR-190 &amp; SR-210 UPDATE</p><p>Traction Law in effect for both canyons. 4WD/AWD or chains required.</p><p>Guardsman Pass is closed for the season.</p>';
    expect(facts(both, CC)).toMatchObject({ corridors: ['lcc', 'bcc'], state: 'traction' });
  });

  it('a sentence naming a corridor road and Empire Pass bears state', () => {
    const html = '<p>The Traction Law is in effect for I-80 Parleys Canyon and Empire Pass/Marsac Avenue (SR-224).</p>';
    expect(facts(html, WB)).toEqual({ corridors: ['parleys'], state: 'traction', traction: true });
  });

  it('an Empire-only post is info on Parleys, also under an SR-224 heading (wasatchback 11632)', () => {
    const p11632 =
      '<p>The Traction Law is in effect for Empire Pass/Marsac Avenue (SR-224) and applies to both travel directions. Traction devices are required for all vehicles. For requirements, click <a href="https://wasatchback.udot.utah.gov/traction-law/">here</a>.</p>';
    expect(facts(p11632, WB)).toEqual({ corridors: ['parleys'], state: null, traction: false });
    expect(facts('<p>SR-224 UPDATE</p><p>Empire Pass is CLOSED for the season.</p>', WB).state).toBeNull();
  });

  it('the Jan 5 Park City forecast (11560: Parleys slush, road snow near Empire Pass) stays on Parleys', () => {
    const post = (JSON.parse(inseason0105) as { posts: { id: number }[] }).posts.find((p) => p.id === 11560);
    expect(classifyPost(post, WB)?.corridors).toEqual(['parleys']);
  });
});

describe('seasonal passes as landmarks: a closure of the canyon below the pass counts', () => {
  it('SR-190 closed at or above a place below Guardsman Pass closes BCC (posts and events)', () => {
    expect(facts('<p>SR-190 is CLOSED at Solitude…, no access to Guardsman Pass.</p>', CC)).toMatchObject({
      corridors: ['bcc'],
      state: 'closed',
    });
    const above = '<p>SR-190 UPDATE</p><p>The road is closed above Solitude to Brighton and Guardsman Pass</p>';
    expect(facts(above, CC)).toMatchObject({ corridors: ['bcc'], state: 'closed' });
    const now = Date.parse('2026-12-28T13:00:00Z');
    const text = 'SR-190 is CLOSED at Solitude, no access to Guardsman Pass';
    const e = {
      id: 'udot-event:2',
      route: 'SR-190',
      layer: 'Incidents',
      full: true,
      startMs: now - 60_000,
      endMs: null,
      text,
    };
    expect(trafficFor('bcc', [e], now).signals).toEqual([{ source: 'UDOT event', raw: text, state: 'closed' }]);
  });

  it('the Empire Pass mirror: SR-224 at Deer Valley or Park City, or outside MP 2-5, is the Parleys corridor', () => {
    const dv = '<p>SR-224 is CLOSED at Deer Valley Drive, no access to Empire Pass.</p>';
    expect(facts(dv, WB)).toMatchObject({ corridors: ['parleys'], state: 'closed' });
    const now = Date.parse('2026-12-28T13:00:00Z');
    const ev = (text: string) => ({
      id: 'udot-event:3',
      route: 'SR-224',
      layer: 'Incidents',
      full: false,
      startMs: now - 60_000,
      endMs: null,
      text,
    });
    const low = 'Road Restrictions, Traction Devices Required SR-224 MP 6 - 9 below Empire Pass';
    expect(trafficFor('parleys', [ev(low)], now).signals.map((s) => [s.source, s.state])).toEqual([
      ['UDOT event', 'traction'],
    ]);
    const pass = 'Road Restrictions, Traction Devices Required SR-224 MP 2 - 5 (Empire Pass)';
    expect(trafficFor('parleys', [ev(pass)], now).signals[0]?.state).toBe('unknown');
  });

  it('Big Cottonwood Canyon closed, then a seasonal Guardsman note: BCC closed', () => {
    const html = '<p>Big Cottonwood Canyon is closed. Guardsman Pass remains closed for the season.</p>';
    expect(facts(html, CC)).toMatchObject({ corridors: ['bcc'], state: 'closed' });
  });

  it('seasonal pass notices that name a place or the route stay notes (posts and events)', () => {
    for (const html of [
      '<p>SR-190 closed from Brighton to Guardsman Pass for the season.</p>',
      '<p>Guardsman Pass (SR-190) is closed for the season at the gate near Brighton.</p>',
    ]) {
      expect(facts(html, CC), html).toMatchObject({ corridors: ['bcc'], state: null });
    }
    expect(facts('<p>Marsac Ave (SR-224) above Deer Valley is closed for the winter.</p>', WB).state).toBeNull();
    const empire =
      '<p>Traction Law in effect for Empire Pass/Marsac Avenue (SR-224) from Deer Valley to Guardsman Pass</p>';
    expect(facts(empire, WB)).toMatchObject({ state: null, traction: false });
    const now = Date.parse('2026-12-28T13:00:00Z');
    const text = 'Seasonal closure SR-190 from Brighton to Guardsman Pass';
    const e = {
      id: 'udot-event:4',
      route: 'SR-190',
      layer: 'Incidents',
      full: true,
      startMs: now - 60_000,
      endMs: null,
      text,
    };
    expect(trafficFor('bcc', [e], now).signals).toEqual([
      { source: 'UDOT event (Guardsman Pass)', raw: text, state: 'unknown' },
    ]);
  });

  it('a place named after the pass only locates it', () => {
    expect(sign('GUARDSMAN PASS CLOSED AT BRIGHTON', 'bcc')).toBe('unknown');
    expect(facts('<p>Guardsman Pass is closed above Brighton for the season.</p>', CC).state).toBeNull();
  });
});

describe('seasonal passes: signs and events', () => {
  it('a bare pass page labels the sign; a corridor road or a separate pass note leaves the rest to bear state', () => {
    expect(sign('TRACTION DEVICES REQ / EMPIRE PASS', 'parleys')).toBe('unknown'); // live sign 6633
    expect(sign('TRACTION LAW IN EFFECT / I-80 AND EMPIRE PASS', 'parleys')).toBe('traction');
    expect(sign('TRACTION LAW IN EFFECT / 4WD AWD OR CHAINS / GUARDSMAN PASS CLOSED', 'bcc')).toBe('traction');
    expect(sign('GUARDSMAN PASS CLOSED', 'bcc')).toBe('unknown');
  });

  it('an I-80 event that also names Empire Pass is a Parleys traction event', () => {
    const now = Date.parse('2026-12-28T13:00:00Z');
    const text =
      'Road Restrictions, Traction Devices Required [For All Vehicles] I-80 Parleys Canyon EB MP 129 - 140 and SR-224 Empire Pass';
    const e = {
      id: 'udot-event:1',
      route: 'I-80',
      layer: 'Incidents',
      full: false,
      startMs: now - 60_000,
      endMs: null,
      text,
    };
    expect(trafficFor('parleys', [e], now).signals).toEqual([{ source: 'UDOT event', raw: text, state: 'traction' }]);
  });
});

describe('seasonal passes: season wording marks only the clause that names the pass', () => {
  const now = Date.parse('2026-12-28T13:00:00Z');
  const event = (route: string, text: string, full: boolean) => ({
    id: 'udot-event:2',
    route,
    layer: 'Incidents',
    full,
    startMs: now - 60_000,
    endMs: null,
    text,
  });
  const p = (t: string, site = CC) => facts(`<p>${t}</p>`, site);

  it('a canyon clause beside a season pass clause keeps the canyon state', () => {
    const mouth =
      'SR-190 is CLOSED at the mouth for avalanche control and Guardsman Pass remains closed for the season.';
    expect(p(mouth)).toMatchObject({ corridors: ['bcc'], state: 'closed' });
    const toBrighton =
      'Big Cottonwood Canyon (SR-190) is closed from the mouth to Brighton; Guardsman Pass remains closed for the season.';
    expect(p(toBrighton)).toMatchObject({ corridors: ['bcc'], state: 'closed' });
    const law = 'Traction Law in effect for SR-190; Guardsman Pass closed for the season.';
    expect(p(law)).toMatchObject({ corridors: ['bcc'], state: 'traction' });
    const sr224 =
      'Traction Law in effect on SR-224 from Kimball Junction to Park City; Empire Pass closed for the season.';
    expect(p(sr224, WB)).toMatchObject({ corridors: ['parleys'], state: 'traction' });
    expect(trafficFor('parleys', [event('SR-224', sr224, false)], now).signals).toEqual([
      { source: 'UDOT event', raw: sr224, state: 'traction' },
    ]);
  });

  it('a seasonal pass event with no milepost stays the Guardsman note', () => {
    const text = 'Road Closed SR-190 Guardsman Pass Rd (Brighton to Midway), seasonal';
    expect(trafficFor('bcc', [event('SR-190', text, true)], now).signals).toEqual([
      { source: 'UDOT event (Guardsman Pass)', raw: text, state: 'unknown' },
    ]);
  });
});
