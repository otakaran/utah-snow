import { describe, expect, it } from 'vitest';
import { MIN } from '../../../shared/time.ts';
import type { RoadStatus } from '../../../shared/types.ts';
import reissuedJson from '../fixtures/roads/20261207-live.json?raw';
import keyedJson from '../fixtures/roads/20261208-keyed.json?raw';
import { roads } from '../roads.ts';
import { ValidationError } from '../types.ts';
import type { RoadsRaw } from './raw.ts';
import { eventKeyed, keyedPage } from './udot-keyed.ts';
import { listRows, trafficRow } from './udot-list.ts';

// Real api/v2 bodies, captured with the key at 2026-12-08T03:44Z.
const NOW = Date.parse('2026-12-08T03:44:00Z');
const keyed = (): RoadsRaw => JSON.parse(keyedJson) as RoadsRaw;
const run = (raw: RoadsRaw, now = NOW) => roads.parse(raw, { now, prev: {} }).rows as Record<string, RoadStatus>;
const sign = (rows: Record<string, RoadStatus>, c: string, id: string) =>
  rows[`roads:${c}`]?.signs.find((s) => s.id === id);

describe('roads keyed (real api/v2 payload)', () => {
  const rows = run(keyed());

  it('segments, passes and their unix-second stamps', () => {
    expect(rows['roads:lcc']?.segments).toEqual([
      {
        name: 'SR-210 Mouth of Little Cottonwood to SR-190',
        roadCondition: 'Dry',
        weatherCondition: 'Fair',
        restriction: 'none',
        at: '2026-12-07T15:18:33.000Z',
      },
      {
        name: 'SR-210 Upper Little Cottonwood Canyon',
        roadCondition: 'icy spots',
        weatherCondition: 'Fair',
        restriction: 'none',
        at: '2026-12-07T15:18:33.000Z',
      },
    ]);
    expect(rows['roads:snowbasin']?.segments.map((s) => s.roadCondition)).toEqual(['Dry', 'Dry', 'wet']);
    expect(rows['roads:lcc']?.pass).toEqual({
      name: 'SR-210 Little Cottonwood Canyon',
      airF: 11,
      windMph: 6,
      gustMph: 7,
      surfaceF: 17,
      surface: 'Damp',
      visMi: 10,
    });
    // String readings; '' is no reading.
    expect(rows['roads:parleys']?.pass).toMatchObject({ airF: 19, surfaceF: null, surface: null, visMi: 8.68 });
  });

  it('signs: all 17 match by Name, pages split on newlines and tabs, NO_MESSAGE is blank', () => {
    expect(Object.values(rows).flatMap((r) => r.signs?.map((s) => s.id) ?? [])).toHaveLength(19); // 6019/6040 twice
    expect(sign(rows, 'bcc', '6040')).toEqual({
      id: '6040',
      name: '9400 S / SR-209 @ 1700 E, SND',
      lines: ['BIG COTTONWOOD', 'CANYON TOP', '29min', 'LITTLE COTTONWOOD', 'CANYON TOP', '21min'],
      travel: [{ dest: 'BIG COTTONWOOD CANYON TOP', min: 29 }],
      advisory: null,
      at: '2026-12-08T02:42:13.000Z',
    });
    expect(sign(rows, 'lcc', '6019')?.travel).toEqual([{ dest: 'LITTLE COTTONWOOD CANYON TOP', min: 21 }]);
    expect(sign(rows, 'parleys', '6014')?.travel).toEqual([
      { dest: 'TIME TO PARK CITY', min: 13 },
      { dest: 'TIME TO I-84', min: 34 },
    ]);
    expect(sign(rows, 'lcc', '3687')).toMatchObject({ lines: [], travel: [], advisory: null });
    expect(sign(rows, 'snowbasin', '6093')?.advisory).toBe(
      'TRUCKS / SEMIS SLOW DOWN / TRUCKS / SEMIS SHARP CURVES AHEAD',
    );
    expect(keyedPage('ANTELOPE DR\n\nVIA SR-177\t18min')).toEqual(['ANTELOPE DR<br/><br/>VIA SR-177\t18min']);
    expect([keyedPage('NO_MESSAGE'), keyedPage(' ')]).toEqual([[], []]);
  });

  it('udot:roads: keyed mode, the canary is the newest travel sign (6036, 12 min old)', () => {
    expect(rows['udot:roads']).toEqual({
      mode: 'keyed',
      reason: null,
      signsAt: '2026-12-08T03:32:23.000Z',
      signsSeenAt: '2026-12-08T03:44:00.000Z',
      signsMissing: 0,
    });
  });

  it('reads like the keyless list: same sign lines and travel for the same text, the same event row', () => {
    const kl = JSON.parse(reissuedJson) as Pick<RoadsRaw, 'signs' | 'traffic'>;
    const klRaw: RoadsRaw = { ...keyed(), keyed: false, conditions: null, passes: null, ...kl, events: undefined };
    const klRows = run(klRaw, Date.parse('2026-12-07T07:05:00Z'));
    const view = (r: Record<string, RoadStatus>, c: string, id: string) => {
      const s = sign(r, c, id);
      return s && { lines: s.lines, travel: s.travel, advisory: s.advisory };
    };
    // Unchanged text 20 h apart: identical views.
    for (const [c, id] of [
      ['lcc', '6019'],
      ['bcc', '6040'],
      ['parleys', '6036'],
      ['parleys', '5991'],
      ['parleys', '6032'],
      ['snowbasin', '6120'],
      ['lcc', '3687'],
    ] as const) {
      expect(view(rows, c, id), `${c} ${id}`).toEqual(view(klRows, c, id));
    }
    // Changed minutes: same destinations.
    const dests = (r: Record<string, RoadStatus>) => sign(r, 'parleys', '6075')?.travel.map((t) => t.dest);
    expect(dests(rows)).toEqual(dests(klRows));
    const ev = (keyed().events as Record<string, unknown>[]).find((e) => e.ID === 39259);
    const kev = listRows(kl.traffic)?.find((o) => o.id === 39259);
    expect(ev && eventKeyed(ev)).toEqual(kev && trafficRow(kev));
    expect(ev && eventKeyed(ev)).toMatchObject({ route: 'SR-224', layer: 'Construction', full: false });
    const culvert = (keyed().events as Record<string, unknown>[]).find((e) => e.ID === 38068);
    expect(culvert && eventKeyed(culvert)).toMatchObject({ route: 'SR-190', layer: 'Construction', full: false });
  });

  it('gate: an empty keyed body is no list; with no WP feed either, the run fails', () => {
    const raw = keyed();
    raw.wp = {};
    raw.conditions = [[]];
    raw.passes = [{ Message: 'Invalid Key' }];
    expect(() => run(raw)).toThrow(ValidationError);
  });

  it('keyed rows take the same pass-only rule: an Empire Pass sign stays unknown, an I-80 event naming it is Parleys', () => {
    const raw = keyed();
    const signs = (raw.signs?.[0] ?? []) as Record<string, unknown>[];
    const empire = signs.find((s) => s.Name === 'Deer Valley Dr / SR-224 SB @ Milepost 5.27, PKC');
    if (empire) empire.Messages = ['TRACTION\nDEVICES REQ', 'EMPIRE\nPASS']; // live sign 6633 on Dec 7, keyed form
    const event = {
      ID: 90001,
      RoadwayName: 'I 80',
      EventType: 'accidentsAndIncidents',
      IsFullClosure: false,
      StartDate: NOW / 1000 - 3600,
      PlannedEndDate: null,
      Location: 'I-80 Parleys Canyon EB MP 129 - 140 and SR-224 Empire Pass',
      Description: 'Road Restrictions, Traction Devices Required [For All Vehicles]',
    };
    raw.events = [...(raw.events as unknown[]), event];
    const parleys = run(raw)['roads:parleys'];
    expect(parleys?.crossChecks.map((c) => [c.source, c.state])).toEqual([
      ['UDOT event', 'traction'],
      ['UDOT sign 3685', 'unknown'],
    ]);
    expect(parleys?.state).toBe('traction');
  });

  it('one renamed keyed sign: only its corridor carries it and says the signs are unobserved', () => {
    const before = roads.parse(keyed(), { now: NOW - 61 * MIN, prev: {} }).rows;
    const raw = keyed();
    const signs = (raw.signs?.[0] ?? []) as Record<string, unknown>[];
    const dv = signs.find((s) => s.Name === 'Deer Valley Dr / SR-224 SB @ Milepost 5.27, PKC');
    if (dv) dv.Name = 'Deer Valley Dr / SR-224 SB @ MP 5.27, PKC'; // 3685 renamed upstream
    const rows = roads.parse(raw, { now: NOW, prev: before }).rows as Record<string, RoadStatus>;
    const noted = (c: string) => rows[`roads:${c}`]?.crossChecks.some((x) => x.source === 'UDOT signs');
    expect(['lcc', 'bcc', 'parleys', 'snowbasin'].map(noted)).toEqual([false, false, true, false]);
    expect(rows['roads:lcc']?.signs.find((s) => s.id === '6019')?.travel).toHaveLength(1); // fresh, not muted
    expect(rows['udot:roads']).toMatchObject({ signsMissing: 1 }); // the health warning stays
  });

  it('the /api/debug/probe list never holds a keyed URL (the probe output is shown in CI logs)', () => {
    expect(roads.probes.filter((p) => /api\/v2|key=/.test(p.url))).toEqual([]);
  });
});
