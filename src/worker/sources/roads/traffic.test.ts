import { describe, expect, it } from 'vitest';
import type { RoadStatus } from '../../../shared/types.ts';
import { roads } from '../roads.ts';
import type { RoadsRaw } from './raw.ts';
import { trafficFor } from './traffic.ts';
import { eventKeyed } from './udot-keyed.ts';
import { trafficRow } from './udot-list.ts';

const CC = 'https://cottonwoodcanyons.udot.utah.gov';
// Keyless traffic row 36810 as served on 2026-10-13 (the seasonal Guardsman Pass gate), trimmed to the fields read.
const GATE = {
  DT_RowId: '36810',
  id: 36810,
  layerName: 'Construction',
  roadwayName: 'SR 190',
  description: 'Road Closure, EB SR-190 at MP 20 (Guardsman Pass Rd). Closed.',
  locationDescription: 'EB SR-190 at MP 20 (Guardsman Pass Rd)',
  startDate: '10/12/26, 9:37 PM',
  endDate: null,
  isFullClosure: true,
};
// The same gate as a keyed api `event` closure (synthetic, in the real api/v2 event shape).
const KEYED_GATE = {
  ID: 90810,
  RoadwayName: 'SR 190',
  EventType: 'roadwork',
  IsFullClosure: true,
  StartDate: 1791862620,
  Location: 'EB SR-190 at MP 20 (Guardsman Pass Rd)',
  Description: 'Road Closure. Closed.',
};
const incident = (id: number, where: string) => ({ ...GATE, id, layerName: 'Incidents', locationDescription: where });

const bcc = (rows: unknown[], events: unknown[] = []): RoadStatus | undefined => {
  const raw: RoadsRaw = {
    keyed: false,
    wp: { [CC]: [] },
    conditions: null,
    passes: null,
    signs: null,
    traffic: [{ recordsTotal: 275, recordsFiltered: rows.length, data: rows }],
    events,
    snowbird: { roads: null, parking: null, alerts: null },
    brighton: null,
    errors: {},
  };
  return roads.parse(raw, { now: Date.parse('2026-10-13T21:00:00Z'), prev: {} }).rows['roads:bcc'] as RoadStatus;
};

describe('roads traffic: Guardsman Pass events never close BCC', () => {
  it('the gate (list Construction row, keyed closure) is the BCC note, neither a closure nor a chip', () => {
    const r = bcc([GATE], [KEYED_GATE]);
    expect([r?.state, r?.advisories]).toEqual(['open', []]);
    expect(r?.guardsman).toBe(
      'Guardsman Pass: EB SR-190 at MP 20 (Guardsman Pass Rd): Road Closure, EB SR-190 at MP 20 (Guardsman Pass Rd). Closed.',
    );
  });

  it('a full SR-190 closure below Brighton still closes BCC, also one that runs up to the pass', () => {
    expect(bcc([incident(1, 'SR-190 at MP 6 (S-Curves)')])?.state).toBe('closed');
    expect(bcc([incident(2, 'SR-190 MP 12 to Guardsman Pass')])?.state).toBe('closed');
  });
});

describe('roads traffic: traction-device incidents', () => {
  // Event 39781 as served on 2026-12-07 (SR 224 search), in TrafficEvent form.
  const EMPIRE = {
    id: 'udot-event:39781',
    route: 'SR-224',
    layer: 'Incidents',
    full: false,
    startMs: Date.parse('2026-11-17T00:09:00Z'),
    endMs: null,
    text: 'Road Restrictions, Traction Devices Required [For All Vehicles] SR-224 MP 2 - 5 (Empire Pass). No Lanes Blocked.',
  };
  const now = Date.parse('2026-12-07T07:05:00Z');

  it('Empire Pass is recorded only; the same requirement on I-80 Parleys is traction', () => {
    expect(trafficFor('parleys', [EMPIRE], now).signals).toEqual([
      { source: 'UDOT event (Empire Pass)', raw: EMPIRE.text, state: 'unknown' },
    ]);
    const i80 = {
      ...EMPIRE,
      route: 'I-80',
      text: EMPIRE.text.replace('SR-224 MP 2 - 5 (Empire Pass)', 'I-80 Parleys Canyon'),
    };
    expect(trafficFor('parleys', [i80], now).signals.map((s) => s.state)).toEqual(['traction']);
  });
});

describe('roads traffic: events filed under a road name reach their corridor', () => {
  const now = Date.parse('2026-12-20T15:00:00Z');
  const closure = (RoadwayName: string, Location: string) =>
    eventKeyed({
      ID: 1,
      RoadwayName,
      Location,
      Description: 'Road Closed, avalanche control',
      EventType: 'accidentsAndIncidents',
      IsFullClosure: true,
      StartDate: now / 1000 - 600,
      PlannedEndDate: null,
    });
  const states = (c: 'bcc' | 'lcc' | 'parleys', e: ReturnType<typeof closure>) =>
    trafficFor(c, [e], now).signals.map((x) => [x.source, x.state]);

  it('canyon road names map to SR-190 / SR-210, other names take the route their location names', () => {
    expect(states('bcc', closure('Big Cottonwood Canyon Road', 'SR-190 MP 5 - 14'))).toEqual([
      ['UDOT event', 'closed'],
    ]);
    expect(states('lcc', closure('Little Cottonwood Canyon Road', 'SR-210 MP 5 - 13'))).toEqual([
      ['UDOT event', 'closed'],
    ]);
    const i80 = closure('Dwight D. Eisenhower Highway', 'EB I-80 Parleys Canyon MP 130');
    expect([i80.route, states('parleys', i80)]).toEqual(['I-80', [['UDOT event', 'closed']]]);
    expect(closure('Homestead Road', 'I-80 at Jeremy Ranch | PIN 19918').route).toBe('I-80');
    expect(closure('Homestead Road', 'Northbound US-89 at Main St').route).toBe('US-89');
    const street = closure('1300 East', '1300 E under I-80 near Parleys Way'); // the route is only mentioned
    expect([street.route, states('parleys', street)]).toEqual([null, []]);
  });

  it('the pass rule still holds for them: mileposts above Brighton are the Guardsman note', () => {
    expect(states('bcc', closure('Big Cottonwood Canyon Road', 'SR-190 MP 18 - 20'))).toEqual([
      ['UDOT event (Guardsman Pass)', 'unknown'],
    ]);
  });

  it('the real BCC culvert event (38068, keyed and keyless) is SR-190', () => {
    const keyless = {
      id: 38068,
      roadwayName: 'Big Cottonwood Canyon Road',
      locationDescription: 'Big Cottonwood Canyon Culvert',
    };
    expect(trafficRow(keyless).route).toBe('SR-190');
  });
});
