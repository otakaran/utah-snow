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
