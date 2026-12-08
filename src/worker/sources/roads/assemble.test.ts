import { describe, expect, it } from 'vitest';
import type { RoadStatus } from '../../../shared/types.ts';
import parkingJson from '../fixtures/roads/20261207-live.json?raw';
import { roads } from '../roads.ts';
import type { RoadsRaw } from './raw.ts';

// The cottonwoodcanyons feed of 2026-12-06 as captured on Dec 7 (Traction Law lifted, Expect delays!, FULL: Alta,
// FULL: Brighton, the 1:45 pm 'Parking update from Alta' that reopened it), replayed through the corridor assembly.
const CC = 'https://cottonwoodcanyons.udot.utah.gov';
type Post = { id: number; date_gmt: string };
const DEC6 = (JSON.parse(parkingJson) as { posts: Post[] }).posts;
const upTo = (list: Post[], iso: string) => list.filter((p) => Date.parse(`${p.date_gmt}Z`) <= Date.parse(iso));
const wpOnly = (posts: Post[]): RoadsRaw => ({
  keyed: false,
  wp: { [CC]: posts },
  conditions: null,
  passes: null,
  signs: null,
  traffic: null,
  snowbird: { roads: null, parking: null, alerts: null },
  brighton: null,
  errors: {},
});
const run = (raw: RoadsRaw, iso: string) =>
  roads.parse(raw, { now: Date.parse(iso), prev: {} }).rows as Record<string, RoadStatus>;

describe('roads assembly: 2026-12-06 Cottonwood feed', () => {
  it('2026-12-06 lot-full posts: the newest same-day parking post per resort wins (Alta reopened at 1:35 pm)', () => {
    const at = (iso: string) => run(wpOnly(upTo(DEC6, iso)), iso);
    expect(at('2026-12-06T19:00:00Z')['roads:lcc']?.parkingFull).toEqual(['alta']);
    expect(at('2026-12-06T19:00:00Z')['roads:bcc']?.parkingFull).toEqual(['brighton']);
    expect(at('2026-12-06T21:00:00Z')['roads:lcc']?.parkingFull).toEqual([]);
    expect(at('2026-12-07T08:00:00Z')['roads:bcc']?.parkingFull).toEqual([]); // a new Denver day
  });

  it("2026-12-06 9:15 am 'Expect delays!' bears state for 6 h, not 12", () => {
    const at = (iso: string) => run(wpOnly(upTo(DEC6, iso)), iso)['roads:lcc']?.state;
    expect(at('2026-12-06T21:00:00Z')).toBe('delays'); // 4.7 h after the post
    expect(at('2026-12-06T23:30:00Z')).toBe('open'); // 7.2 h after
  });
});
