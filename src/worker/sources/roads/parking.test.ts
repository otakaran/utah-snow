import { describe, expect, it } from 'vitest';
import type { RoadStatus } from '../../../shared/types.ts';
import { roads } from '../roads.ts';
import { parkingIn, parkingOpenIn } from './parking.ts';
import type { RoadsRaw } from './raw.ts';

const U = (s: string) => s.toUpperCase();
const CC = 'https://cottonwoodcanyons.udot.utah.gov';

describe('parkingIn / parkingOpenIn', () => {
  it('reads full and at-capacity in either order, and not a full road closure', () => {
    expect(parkingIn(U('SR-210: Parking is full at Alta'))).toEqual(['alta']);
    expect(parkingIn(U('SR-210: Alta parking lots are still FULL'))).toEqual(['alta']);
    expect(parkingIn(U('SR-210 UPDATE: Alta Ski Area parking remains at capacity'))).toEqual(['alta']);
    expect(parkingIn(U('FULL: Snowbird Entry 2 and Entry 4 parking'))).toEqual(['snowbird']);
    expect(parkingIn(U('SR-210: Alta: FULL ROAD CLOSURE above Snowbird'))).toEqual([]);
    expect(parkingIn(U('Alta: FULL CLOSURE of the road above Snowbird'))).toEqual([]);
  });

  it('splits clauses on ";" and ".": a full lot and an available one in one line', () => {
    const t = U('SR-210 Snowbird Entry 1 parking is FULL; Alta parking available');
    expect([parkingIn(t), parkingOpenIn(t)]).toEqual([['snowbird'], ['alta']]);
    const b = U('SR-190: Solitude parking lots are full. Brighton parking available.');
    expect([parkingIn(b), parkingOpenIn(b)]).toEqual([['solitude'], ['brighton']]);
  });

  it("'nearly full' / 'almost at capacity' is filling, not full", () => {
    expect(parkingIn(U('SR-210: Alta parking lots are nearly full'))).toEqual([]);
    expect(parkingIn(U('Snowbird lots are almost full'))).toEqual([]);
    expect(parkingIn(U('Alta parking is nearly at capacity'))).toEqual([]);
  });

  it("'Parking update' is a reopen only when the post says nothing of full or capacity", () => {
    expect(parkingOpenIn(U('Parking update from Alta…\nLots remain at capacity.'))).toEqual([]);
    expect(parkingOpenIn(U('Parking update from Alta: lots are nearly full'))).toEqual([]);
  });

  it("'no … available', 'sold out' and 'limited' are never a reopen, and do not set full either", () => {
    expect(parkingOpenIn(U('Parking update from Alta: no parking available.'))).toEqual([]);
    expect(parkingOpenIn(U('Parking update from Brighton: reservation lot sold out'))).toEqual([]);
    expect(parkingOpenIn(U('Alta parking is not available'))).toEqual([]);
    expect(parkingIn(U('Parking update from Brighton: reservation lot sold out'))).toEqual([]);
    expect(parkingIn(U('SR-210: Alta parking is still limited'))).toEqual([]);
  });

  it("only a definite status counts as open: UDOT's 'Parking update' notice yes, a mention no", () => {
    expect(parkingOpenIn(U('SR-210: Parking update from Alta Ski Area and Town of Alta'))).toEqual(['alta']);
    expect(parkingOpenIn(U('Alta parking is open again'))).toEqual(['alta']);
    expect(parkingOpenIn(U('Alta parking: please carpool'))).toEqual([]);
  });
});

describe('lot status through the day: the newest definite post decides', () => {
  const post = (id: number, gmt: string, html: string) => ({
    id,
    date_gmt: gmt,
    link: '',
    content: { rendered: html },
  });
  const run = (posts: unknown[], iso: string) => {
    const raw: RoadsRaw = {
      keyed: false,
      wp: { [CC]: posts },
      conditions: null,
      passes: null,
      signs: null,
      traffic: null,
      snowbird: { roads: null, parking: null, alerts: null },
      brighton: null,
      errors: {},
    };
    return (roads.parse(raw, { now: Date.parse(iso), prev: {} }).rows['roads:lcc'] as RoadStatus).parkingFull;
  };
  const full = post(
    1,
    '2026-12-28T16:00:00',
    '<p>🅿️ SR-210 UPDATE</p><p>❌ FULL: Alta Ski Area and Town of Alta parking</p>',
  );

  it('a later "still at capacity" post keeps the chip, a bare mention changes nothing, a reopen clears it', () => {
    const still = post(2, '2026-12-28T17:00:00', '<p>SR-210 UPDATE: Alta Ski Area parking remains at capacity</p>');
    const mention = post(3, '2026-12-28T18:00:00', '<p>SR-210: Alta parking: please carpool</p>');
    const open = post(4, '2026-12-28T19:00:00', '<p>SR-210: Alta parking is open again</p>');
    expect(run([still, full], '2026-12-28T17:30:00Z')).toEqual(['alta']);
    expect(run([mention, still, full], '2026-12-28T18:30:00Z')).toEqual(['alta']);
    expect(run([open, mention, still, full], '2026-12-28T19:30:00Z')).toEqual([]);
  });

  it('a "Parking update" that says lots remain at capacity, or a "nearly full" post, leaves the chip as it was', () => {
    const update = post(
      5,
      '2026-12-28T17:00:00',
      '<p>🅿️ SR-210 UPDATE</p><p>Parking update from Alta…</p><p>Lots remain at capacity.</p>',
    );
    expect(run([update, full], '2026-12-28T17:30:00Z')).toEqual(['alta']);
    const limited = post(
      7,
      '2026-12-28T17:00:00',
      '<p>SR-210: Parking update from Alta</p><p>Parking is still limited</p>',
    );
    expect(run([limited, full], '2026-12-28T17:30:00Z')).toEqual(['alta']);
    const nearly = post(6, '2026-12-28T15:00:00', '<p>SR-210: Alta parking lots are nearly full</p>');
    expect(run([nearly], '2026-12-28T15:30:00Z')).toEqual([]);
  });
});
