import { describe, expect, it } from 'vitest';
import { RESORTS } from '../../config/resorts.ts';
import {
  afterLastChair,
  closureNotice,
  dayWindow,
  LAST_CHAIR_FALLBACK,
  lastChair,
  liftDay,
  liftHours,
  liftId,
  liftsRunning,
} from './lifts.ts';
import { HOUR, zonedToUtc } from './time.ts';
import type { LiftState, LiftStatus, ResortSnapshot } from './types.ts';

describe('liftId', () => {
  it('slugs display names and trims edge dashes', () => {
    expect(liftId('Aerial Tram')).toBe('aerial-tram');
    expect(liftId(' Gad 2 (Lower) ')).toBe('gad-2-lower');
    expect(liftId("Catherine's Pass")).toBe('catherine-s-pass');
  });
});

describe('liftHours', () => {
  it('reads the resort hour formats', () => {
    expect(liftHours('9 am - 3:45 pm')).toEqual({ opensAt: '09:00', closesAt: '15:45' });
    expect(liftHours('9:00 AM – 4:00 PM')).toEqual({ opensAt: '09:00', closesAt: '16:00' });
    expect(liftHours('8:30 a.m. to 4 p.m.')).toEqual({ opensAt: '08:30', closesAt: '16:00' });
  });

  it('returns nulls without a range', () => {
    expect(liftHours('TBD')).toEqual({ opensAt: null, closesAt: null });
    expect(liftHours(null)).toEqual({ opensAt: null, closesAt: null });
  });
});

describe('dayWindow', () => {
  const day = [
    { lifts: ['a'], open: '09:00', close: '16:00' },
    { lifts: ['b'], open: '08:45', close: '15:30' },
  ];

  it('spans the earliest opening to the latest closing, the early-season window included', () => {
    expect(dayWindow({ day, source: 'test' })).toEqual({ open: '08:45', close: '16:00' });
    const early = { lifts: 'all', open: '09:30', close: '16:30' } as const;
    expect(dayWindow({ day, early, source: 'test' })).toEqual({ open: '08:45', close: '16:30' });
  });

  it('Solitude opens at 9:00 until its 8 AM schedule has a posted start date (early season, Dec 2026)', () => {
    expect(dayWindow(RESORTS.solitude.liftHours)).toEqual({ open: '09:00', close: '16:00' });
    expect(RESORTS.solitude.liftHours.day.every((w) => w.open === '09:00')).toBe(true);
  });
});

const at = (local: string): number => zonedToUtc(local) ?? Number.NaN;
type Lifts = Parameters<typeof liftDay>[1];
const row = (state: LiftState, opensAt: string | null, closesAt: string | null): LiftStatus => ({
  ...{ id: `${opensAt}-${closesAt}-${state}`, name: 'L', raw: state, state },
  ...{ opensAt, closesAt },
});
const lifts = (open: number, list: LiftStatus[] = []): Lifts => ({ open, hold: 0, list });

describe('liftDay (where the lift day stands)', () => {
  it('keeps outlier lifts (Hail Peak 07:00-17:00) out of the window', () => {
    const hail = { ...row('scheduled', '07:00', '17:00'), name: 'Hail Peak Express' };
    const dv = lifts(0, [hail, row('scheduled', '09:00', '16:15')]);
    expect(liftDay('deer-valley', dv, at('2027-01-05 07:30'))).toMatchObject({
      phase: 'before',
      opens: '09:00',
      closes: '16:15',
    });
    expect(dayWindow(RESORTS.snowbird.liftHours)).toEqual({ open: '09:00', close: '16:30' }); // config without Chickadee
  });

  it('takes the window from live rows that are not closed, else the config (Alta all closed overnight)', () => {
    const dv = lifts(0, [
      row('scheduled', '09:00', '16:15'),
      row('scheduled', '08:45', '16:30'),
      row('closed', '07:00', '17:00'),
    ]);
    const early = liftDay('deer-valley', dv, at('2027-01-05 05:30'));
    expect(early).toEqual({ phase: 'before', opens: '08:45', closes: '16:30', night: false });
    expect(liftDay('deer-valley', dv, at('2027-01-05 08:45')).phase).toBe('day');
    const alta = lifts(0, [row('closed', '09:15', '16:30')]);
    expect(liftDay('alta', alta, at('2027-01-05 09:14')).phase).toBe('before');
    expect(liftDay('alta', alta, at('2027-01-05 09:15')).phase).toBe('day');
    expect(liftDay('alta', alta, at('2027-01-05 16:29')).phase).toBe('day');
    const late = liftDay('alta', alta, at('2027-01-05 16:30'));
    expect(late).toMatchObject({ phase: 'after', opens: '09:15', closes: '16:30' });
  });

  it('counts Brighton night riding only on a posted night while the feed reports lifts open', () => {
    const night = lifts(3, [row('open', '16:00', '21:00')]); // a night row never stretches the day window
    const fri = liftDay('brighton', night, at('2027-01-08 19:30'));
    expect(fri).toEqual({ phase: 'day', opens: '09:00', closes: '16:00', night: true });
    expect(liftDay('brighton', lifts(0), at('2027-01-08 19:30')).phase).toBe('after'); // Friday, nothing open
    expect(liftDay('brighton', night, at('2027-01-05 19:30')).phase).toBe('after'); // Tuesday: no night riding
    expect(liftDay('brighton', night, at('2026-12-31 19:30')).phase).toBe('after'); // a posted no-night date
    expect(liftDay('brighton', night, at('2027-01-08 21:00')).phase).toBe('after');
  });

  it('never reads overnight open or expected rows as night riding (Snowbird, Snowbasin)', () => {
    const sb = { open: 0, hold: 0, scheduled: 5, list: [row('scheduled', '09:00', '16:00')] };
    expect(liftDay('snowbird', sb, at('2027-01-08 23:15')).phase).toBe('after');
    expect(liftDay('snowbasin', lifts(5, [row('open', '09:00', '16:00')]), at('2027-01-08 19:30')).phase).toBe('after');
  });
});

describe('lastChair (the evening switch)', () => {
  const block = (season: ResortSnapshot['season'], list: LiftStatus[]) => ({
    data: { season, lifts: { open: 0, hold: 0, scheduled: 0, total: list.length, list } } as unknown as ResortSnapshot,
  });

  it("is the latest day-window close among in-season resorts; Snowbird's Chickadee (an outlier) does not count", () => {
    const now = at('2027-01-05 16:45');
    const resorts = {
      alta: block('closed-for-day', [row('closed', '09:15', '16:30')]),
      brighton: block('open', [row('open', '16:00', '21:00')]), // night riding is ignored
      snowbasin: block('preseason', [row('scheduled', '09:00', '18:00')]),
    };
    expect(lastChair(resorts, now)).toBe('16:30');
    expect(afterLastChair(resorts, at('2027-01-05 16:29'))).toBe(false);
    expect(afterLastChair(resorts, now)).toBe(true);
    const named = (name: string, closesAt: string) => ({ ...row('scheduled', '09:00', closesAt), name });
    const bird = { ...resorts, snowbird: block('open', [named('Wilbere', '16:30'), named('Chickadee', '17:00')]) };
    expect(lastChair(bird, now)).toBe('16:30');
    expect(afterLastChair(bird, at('2027-01-05 16:29'))).toBe(false);
    expect(afterLastChair(bird, at('2027-01-05 16:30'))).toBe(true);
    const odd = { snowbird: block('open', [named('Gadzoom', '19:45')]) }; // one bad row: clamped to 60 min
    expect(lastChair(odd, now)).toBe('17:30');
  });

  it('falls back to 16:30 without in-season rows (the e2e seed stores {})', () => {
    expect(lastChair({ alta: { data: {} as ResortSnapshot } }, at('2027-01-05 12:00'))).toBe(LAST_CHAIR_FALLBACK);
    expect(lastChair(undefined, at('2027-01-05 12:00'))).toBe('16:30');
  });
});

describe('liftsRunning (closed is red only in season, inside the lift day)', () => {
  const { open, close } = dayWindow(RESORTS.alta.liftHours);
  const off = (hm: string, offset: number) => at(`2026-12-28 ${hm}`) + offset;
  const d = (season: ResortSnapshot['season'] | undefined) => ({ season }) as Partial<ResortSnapshot>;

  it('is off pre-season and without a report, even inside lift hours', () => {
    expect(liftsRunning('alta', d('preseason'), off(open, HOUR))).toBe(false);
    expect(liftsRunning('alta', d('unknown'), off(open, HOUR))).toBe(false);
    expect(liftsRunning('alta', undefined, off(open, HOUR))).toBe(false);
  });

  it('is on in season inside lift hours and off outside them and during night riding', () => {
    expect(liftsRunning('alta', d('open'), off(open, HOUR))).toBe(true);
    expect(liftsRunning('alta', d('closed-for-day'), off(open, HOUR))).toBe(true);
    expect(liftsRunning('alta', d('open'), off(close, HOUR))).toBe(false);
    expect(liftsRunning('alta', d('open'), off(open, -HOUR / 2))).toBe(false);
    const night = { season: 'open', lifts: lifts(3, [row('open', '16:00', '21:00')]) } as Partial<ResortSnapshot>;
    expect(liftsRunning('brighton', night, at('2027-01-08 19:30'))).toBe(false);
  });
});

describe('closureNotice (explicit whole-resort closure in a staff banner)', () => {
  it('reads the resort, the mountain or all lifts closed today, never one lift or area', () => {
    const yes = [
      'Alta is closed today due to avalanche danger.',
      'Brighton will not open today due to high winds.',
      'The resort will remain closed today.',
      'We are closed today. Stay safe!',
      'No lifts will operate today.',
      'Closed today: interlodge in effect.',
      'All lifts are closed for the day.',
    ];
    for (const a of yes) expect(closureNotice([a], a.startsWith('Brighton') ? 'Brighton' : 'Alta'), a).toBe(true);
    const no = [
      'Collins is closed today for avalanche work.',
      'Mineral Basin remains closed.',
      'Powderhorn chairlift is now open along with all trails in Wanderer Bowl.',
      'The resort is closed to uphill traffic until further notice.',
      'All lifts are on a weather hold.',
      'Parking is closed today after 10 AM.',
    ];
    for (const a of no) expect(closureNotice([a], 'Alta'), a).toBe(false);
    expect(closureNotice(undefined, 'Alta')).toBe(false);
  });
});
