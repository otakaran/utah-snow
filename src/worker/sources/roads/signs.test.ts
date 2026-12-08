import { describe, expect, it } from 'vitest';
import { BASES } from '../../../../config/bases.ts';
import { liveDelayMin } from '../../../shared/geo.ts';
import { isoUtc } from '../../../shared/time.ts';
import type { RoadStatus, Snapshot } from '../../../shared/types.ts';
import liveJson from '../fixtures/roads/20261012-live.json?raw';
import reissuedJson from '../fixtures/roads/20261207-live.json?raw';
import { roads } from '../roads.ts';
import type { RoadsRaw } from './raw.ts';
import { parsePage, signSignal, signView } from './signs.ts';
import { keyedPage } from './udot-keyed.ts';

const CC = 'https://cottonwoodcanyons.udot.utah.gov';
const WB = 'https://wasatchback.udot.utah.gov';
const OV = 'https://ogdenvalley.udot.utah.gov';
const NOW = Date.parse('2026-12-07T07:05:00Z');
const reissued = JSON.parse(reissuedJson) as Pick<RoadsRaw, 'signs' | 'traffic'>;
const raw = (signs: unknown[] | null, traffic: unknown[] | null = null): RoadsRaw => ({
  keyed: false,
  wp: { [CC]: [], [WB]: [], [OV]: [] },
  conditions: null,
  passes: null,
  signs,
  traffic,
  snowbird: { roads: null, parking: null, alerts: null },
  brighton: null,
  errors: {},
});
const run = (r: RoadsRaw, prev: Record<string, unknown> = {}) =>
  roads.parse(r, { now: NOW, prev }).rows as Record<string, RoadStatus>;
// The rows written before UDOT re-issued its sign ids (configured ids, October stamps).
const october = (() => {
  const r = JSON.parse(liveJson) as RoadsRaw;
  return roads.parse(r, { now: Date.parse('2026-10-13T02:10:00Z'), prev: {} }).rows;
})();
const page = (total: number, data: unknown[]) => ({ recordsTotal: total, recordsFiltered: total, data });
const SIGN_6587 = {
  DT_RowId: '6587',
  name: '6200 S / SR-190 @ 3200 E, HDY',
  message: 'BIG  COTTONWOOD<br/>CANYON  TOP<br/>22min',
  lastUpdated: '12/7/26, 12:03 AM',
};

describe('roads signs: rows match their configured alias by UDOT name (ids re-issued after Nov 5 2026)', () => {
  it('a complete full pull is authoritative: 6587 is 6019, and a sign it lacks (6040) is dropped', () => {
    const bcc = run(raw([page(1, [SIGN_6587])]), october)['roads:bcc'];
    expect(bcc?.signs.map((s) => [s.id, s.travel, s.at])).toEqual([
      ['6019', [{ dest: 'BIG COTTONWOOD CANYON TOP', min: 22 }], '2026-12-07T07:03:00.000Z'],
    ]);
  });

  it('a short or partly failed full pull is not authoritative: signs it lacks are carried', () => {
    const ids = (signs: unknown[]) => run(raw(signs), october)['roads:bcc']?.signs.map((s) => s.id);
    const other = { DT_RowId: '6999', name: 'I-15 NB @ 600 N, SLC', message: 'DRIVE SAFE', lastUpdated: '' };
    expect(ids([page(3, [SIGN_6587, other])])).toEqual(['6019', '6040', '2440']); // 2 of 3 rows
    expect(ids([page(3, [SIGN_6587, other]), null])).toEqual(['6019', '6040', '2440']); // page 2 failed
    expect(ids([page(2, [SIGN_6587, other])])).toEqual(['6019']); // complete: 6040 and 2440 are gone
  });

  it('a search-only tick keeps the previous views of the signs it did not return', () => {
    const search = { recordsTotal: 226, recordsFiltered: 1, data: [SIGN_6587] };
    const bcc = run(raw([search]), october)['roads:bcc'];
    expect(bcc?.signs.map((s) => [s.id, s.at])).toEqual([
      ['6019', '2026-12-07T07:03:00.000Z'],
      ['6040', expect.stringMatching(/^2026-10-/)],
      ['2440', expect.stringMatching(/^2026-10-/)],
    ]);
  });

  it('the live Dec 7 pages: every configured sign is found under its alias, with live minutes', () => {
    const rows = run(raw(reissued.signs), october);
    const ids = (c: string) => rows[`roads:${c}`]?.signs.map((s) => s.id);
    expect(ids('lcc')).toEqual(['6019', '6040', '3687', '3688', '3707']);
    expect(ids('parleys')).toEqual(['6014', '6036', '6075', '5991', '6032', '3395', '3685']);
    expect(ids('snowbasin')).toEqual(['6060', '6120', '6125', '6093']);
    expect(rows['roads:bcc']?.signs.find((s) => s.id === '6040')?.travel).toEqual([
      { dest: 'BIG COTTONWOOD CANYON TOP', min: 29 },
    ]);
    expect(rows['roads:parleys']?.signs.find((s) => s.id === '6014')?.travel[0]).toEqual({
      dest: 'TIME TO PARK CITY',
      min: 14,
    });
  });

  it('Empire Pass (sign 3685, UDOT 6633, and event 39781 on SR-224) never sets Parleys traction or delays', () => {
    const parleys = run(raw(reissued.signs, reissued.traffic), october)['roads:parleys'];
    expect([parleys?.state, parleys?.tractionLaw]).toEqual(['open', false]);
    expect(parleys?.crossChecks.filter((c) => c.source !== 'UDOT list').map((c) => [c.source, c.state])).toEqual([
      ['UDOT event (Empire Pass)', 'unknown'],
      ['UDOT sign 3685', 'unknown'],
    ]);
  });

  it('keyed: a sign whose ADX Id is unknown still lands on its alias by Name', () => {
    const r = raw(null);
    r.keyed = true;
    const sign = {
      Id: 'ADX--99001',
      Name: '9400 S / SR-209 @ 1700 E, SND',
      Messages: ['BIG  COTTONWOOD\nCANYON  TOP\n29min'],
      LastUpdated: NOW / 1000 - 120,
    };
    r.signs = [[sign, { ...sign, Id: 'ADX--99002', Name: 'I-15 NB @ 600 N' }]];
    const bcc = run(r, october)['roads:bcc'];
    // 16 of the 17 names are missing: the list is partial, so the others are carried (muted: never observed)
    expect(bcc?.signs.map((s) => [s.id, s.travel[0]?.min])).toEqual([
      ['6019', undefined],
      ['6040', 29],
      ['2440', undefined],
    ]);
    expect(bcc?.signsSeenAt).toBeNull();
  });

  it('signSignal: a seasonal-pass sign is recorded only', () => {
    const view = {
      id: '3685',
      name: '',
      lines: [],
      travel: [],
      advisory: 'TRACTION DEVICES REQ / EMPIRE PASS',
      at: null,
    };
    expect(signSignal(view, 'parleys')?.state).toBe('unknown');
    expect(signSignal({ ...view, advisory: 'TRACTION DEVICES REQ' }, 'parleys')?.state).toBe('traction');
  });

  it('travel times of an hour or more: "1hr 5min" is 65 min, the hours never land in the destination', () => {
    const travel = (page: string) => parsePage(page).travel;
    // keyed form (newline pages, tab before the time) and keyless form (<br/>, &nbsp;)
    expect(keyedPage('BIG  COTTONWOOD\nCANYON  TOP\n1hr 5min').flatMap(travel)).toEqual([
      { dest: 'BIG COTTONWOOD CANYON TOP', min: 65 },
    ]);
    expect(keyedPage('TIME TO\nPARK CITY\t1hr 25min\nI-84\t34min').flatMap(travel)).toEqual([
      { dest: 'TIME TO PARK CITY', min: 85 },
      { dest: 'TIME TO I-84', min: 34 },
    ]);
    expect(travel('BIG  COTTONWOOD<br/>CANYON  TOP<br/>2hr 42min')).toEqual([
      { dest: 'BIG COTTONWOOD CANYON TOP', min: 162 },
    ]);
    expect(travel('TIME TO<br/>PARK CITY&nbsp;1hr<br/>I-84&nbsp;2 HR')).toEqual([
      { dest: 'TIME TO PARK CITY', min: 60 },
      { dest: 'TIME TO I-84', min: 120 },
    ]);
    expect(travel('ST GEORGE<br/>13 MINS')).toEqual([{ dest: 'ST GEORGE', min: 13 }]);
  });

  it('an hour-plus keyed sign reaches liveDelayMin whole: LCC "1hr 5min" is +41 over the 24 min baseline', () => {
    const r = raw(null);
    r.keyed = true;
    const sign = {
      Name: '6200 S / SR-190 @ 3200 E, HDY',
      Messages: ['LITTLE  COTTONWOOD\nCANYON  TOP\n1hr 5min'],
      LastUpdated: NOW / 1000 - 120,
    };
    r.signs = [[sign]];
    const data = run(r)['roads:lcc'];
    const meta = { source: 'roads:lcc', fetchedAt: null, okAt: isoUtc(NOW), asOf: null };
    const snap = { roads: { lcc: { data, meta: { ...meta, status: 'ok', failCount: 0, staleAfterMin: 25 } } } };
    expect(liveDelayMin(snap as unknown as Snapshot, 'alta', BASES['cottonwood-heights'], NOW)).toBe(41);
  });

  it('two rows with one configured name: the newer one wins, on a tie the one with a message', () => {
    const r = raw(null);
    r.keyed = true;
    const live = { Name: '6200 S / SR-190 @ 3200 E, HDY', Messages: ['LITTLE  COTTONWOOD\nCANYON  TOP\n21min'] };
    const at = (min: number) => NOW / 1000 - min * 60;
    const lcc = (rows: unknown[]) => run({ ...r, signs: [rows] })['roads:lcc']?.signs.find((s) => s.id === '6019');
    const blank = { ...live, Messages: ['NO_MESSAGE'] };
    expect(
      lcc([
        { ...live, LastUpdated: at(5) },
        { ...blank, LastUpdated: at(900) },
      ])?.travel,
    ).toHaveLength(1);
    expect(
      lcc([
        { ...blank, LastUpdated: at(5) },
        { ...live, LastUpdated: at(5) },
      ])?.travel,
    ).toHaveLength(1);
    expect(
      lcc([
        { ...live, LastUpdated: at(5) },
        { ...blank, LastUpdated: at(5) },
      ])?.travel,
    ).toHaveLength(1);
    expect(
      lcc([
        { ...live, LastUpdated: at(900) },
        { ...blank, LastUpdated: at(5) },
      ])?.travel,
    ).toEqual([]);
  });

  it('a duration in closure or delay wording is advisory text, not a trip', () => {
    const lcc = (msg: string) =>
      signSignal(signView({ id: '3687', name: '', pages: keyedPage(msg), at: null }, 'lcc'), 'lcc');
    expect(parsePage('LCC CANYON<br/>CLOSED NEXT 2 HRS').travel).toEqual([]);
    expect(lcc('LCC CANYON\nCLOSED NEXT 2 HRS')?.state).toBe('closed');
    expect(lcc('EXPECT DELAYS\nUP TO 1 HR')?.state).toBe('delays');
    expect(parsePage('CLOSED<br/>REOPENS IN 1HR 30MIN')).toMatchObject({
      travel: [],
      advisory: ['CLOSED', 'REOPENS IN 1HR 30MIN'],
    });
    expect(parsePage('TIME TO<br/>PARK CITY<br/>1 HR').travel).toEqual([{ dest: 'TIME TO PARK CITY', min: 60 }]);
  });
});
