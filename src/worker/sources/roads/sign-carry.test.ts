import { describe, expect, it } from 'vitest';
import { isoUtc, MIN } from '../../../shared/time.ts';
import type { RoadStatus } from '../../../shared/types.ts';
import { parseRoads } from './parse.ts';
import type { RoadsRaw } from './raw.ts';

const CC = 'https://cottonwoodcanyons.udot.utah.gov';
const NOW = Date.parse('2026-12-28T15:00:00Z');
const closed = { id: '3687', name: 'x', lines: ['LCC', 'CANYON CLOSED'], travel: [], advisory: 'LCC CANYON CLOSED' };
const times = { id: '6019', name: 'y', lines: ['LITTLE COTTONWOOD', '21min'], advisory: null };
const prevLcc = (seenMinAgo: number | null) => ({
  'roads:lcc': {
    corridor: 'lcc',
    state: 'closed',
    tractionLaw: false,
    signs: [
      { ...times, travel: [{ dest: 'LITTLE COTTONWOOD CANYON TOP', min: 21 }], at: isoUtc(NOW - 3 * 24 * 60 * MIN) },
      { ...closed, at: isoUtc(NOW - 3 * 24 * 60 * MIN) },
    ],
    crossChecks: [],
    advisories: [],
    segments: [],
    parkingFull: [],
    ...(seenMinAgo === null ? {} : { signsSeenAt: isoUtc(NOW - seenMinAgo * MIN) }),
  },
});
// A tick that observes no sign: every sign fetch failed (signs null), or a keyless search without them.
const raw = (signs: unknown[] | null): RoadsRaw => ({
  keyed: false,
  wp: { [CC]: [] },
  conditions: null,
  passes: null,
  signs,
  traffic: null,
  snowbird: { roads: null, parking: null, alerts: null },
  brighton: null,
  errors: {},
});
const lcc = (r: RoadsRaw, prev: Record<string, unknown>) =>
  (parseRoads(r, { now: NOW, prev }).rows as Record<string, RoadStatus>)['roads:lcc'];

describe('carried signs (2026-12 review: a 3-day-old "CANYON CLOSED" page kept closing LCC)', () => {
  it('a carried closure sign survives a missed pull', () => {
    const row = lcc(raw(null), prevLcc(20));
    expect([row?.state, row?.signsSeenAt]).toEqual(['closed', isoUtc(NOW - 20 * MIN)]);
    expect(row?.signs[0]?.travel).toHaveLength(1);
  });

  it('after 60 min unobserved it stops closing the canyon, loses its minutes, and the row says so', () => {
    const search = [{ recordsTotal: 226, recordsFiltered: 0, data: [] }];
    for (const [r, prev] of [
      [raw(null), prevLcc(61)],
      [raw(search), prevLcc(61)],
      [raw(null), prevLcc(null)], // a row written before signsSeenAt existed
    ] as const) {
      const row = lcc(r, prev);
      expect(row?.state).not.toBe('closed');
      expect(row?.signs.map((s) => [s.id, s.travel, s.advisory])).toEqual([
        ['6019', [], null],
        ['3687', [], null],
      ]);
      expect(row?.crossChecks.find((c) => c.source === 'UDOT signs')?.raw).toMatch(/^(not|never) observed/);
    }
  });

  it('the note stays on every tick while the signs stay unobserved (61, 62, 400 min)', () => {
    let prev: Record<string, unknown> = prevLcc(0);
    for (const min of [61, 62, 400]) {
      const out = parseRoads(raw(null), { now: NOW + min * MIN, prev }).rows as Record<string, RoadStatus>;
      const row = out['roads:lcc'];
      expect([min, row?.state, row?.signsSeenAt]).toEqual([min, 'open', isoUtc(NOW)]);
      expect(row?.crossChecks.find((c) => c.source === 'UDOT signs')?.raw, `t+${min}`).toBe(
        `not observed since ${isoUtc(NOW)}; carried sign text and minutes ignored`,
      );
      prev = out;
    }
  });

  it('a complete pull observes the signs again', () => {
    const page = { recordsTotal: 1, recordsFiltered: 1, data: [{ DT_RowId: '1', name: 'z', message: '' }] };
    const row = lcc(raw([page]), prevLcc(300));
    expect([row?.signsSeenAt, row?.signs]).toEqual([isoUtc(NOW), []]); // complete: a missing sign is gone
  });
});
