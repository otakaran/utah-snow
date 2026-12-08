import { describe, expect, it } from 'vitest';
import type { CapDay } from '../../../shared/caps.ts';
import { parkingCal } from '../../../shared/parking.ts';
import { daysLeft, driveText, liftsText, parkingTag, preseasonLine, windTag, windText } from './resort-facts.ts';

describe('card facts', () => {
  it('formats lifts, wind, drive and the pre-season line', () => {
    expect(liftsText({ open: 8, hold: 2, total: 11 })).toBe('8/11 (+2 hold)');
    expect(liftsText(undefined)).toBe('—');
    expect(windText({ summitWindMph: 22, summitGustMph: 41, windDir: 'WNW' }, 'imperial')).toBe('WNW 22 mph, gust 41');
    expect(windText({ summitWindMph: 22, summitGustMph: null, windDir: null }, 'metric')).toBe('35 km/h');
    expect(windText({}, 'imperial')).toBe('—');
    expect(windText({ summitWindMph: null, summitGustMph: 4, windDir: null }, 'imperial')).toBe('gust 4 mph');
    expect(windTag({ windFrom: 'HDP', gustOnly: true })).toBe(' · gust NWS HDP'); // review: Alta's own NW 6 mph
    expect(windTag({ windFrom: 'BRW', gustOnly: false })).toBe(' · NWS BRW');
    expect(windTag({ windFrom: null, gustOnly: false })).toBe('');
    expect(driveText(26, 8, false)).toBe('26 min (+8 live)');
    expect(driveText(26, 0, true)).toBe('≈ 26 min');
    expect(preseasonLine('alta', '2026-11-22')).toBe('Pre-season – projected open Nov 25');
    expect(preseasonLine('alta', '2026-11-26')).toBe('Pre-season – not open yet (was projected Nov 25)');
    expect(preseasonLine('brighton', '2026-11-22')).toBe('Pre-season – opening date TBA');
  });
});

describe('parkingTag (parking#10)', () => {
  it('says which day the reservation chip covers, and the live lot state today', () => {
    expect(parkingTag(parkingCal('alta', '2026-12-27'), '2026-12-06', null)).toBe('P · Reservation Sun, Dec 27');
    expect(parkingTag(parkingCal('alta', '2026-12-27'), '2026-12-27', null)).toBe('P · Parking reservation');
    expect(parkingTag(parkingCal('alta', '2027-01-05'), '2027-01-05', null)).toBeNull(); // a free weekday
    expect(parkingTag(parkingCal('alta', '2027-01-05'), '2027-01-05', 'Lot full')).toBe('P · Lot full');
    expect(parkingTag(parkingCal('alta', '2027-01-09'), '2027-01-08', 'Lot full')).toBe('P · Reservation Sat, Jan 9');
  });
});

describe('daysLeft', () => {
  const days: CapDay[] = [
    { personId: 'ana', date: '2026-12-27', resortId: 'brighton', status: 'skied' },
    { personId: 'eva', date: '2026-12-27', resortId: 'brighton', status: 'skied' },
    { personId: 'eva', date: '2026-12-28', resortId: 'brighton', status: 'planned' },
  ];

  it('shows me and the crew minimum number first, unlimited for Solitude, full caps without a crew', () => {
    expect(daysLeft('brighton', days, ['ana', 'eva'], 'ana')).toEqual([
      { n: 6, label: 'me' },
      { n: 5, label: 'crew min' },
    ]);
    expect(daysLeft('brighton', days, ['ana', 'eva'], null)).toEqual([{ n: 5, label: 'crew min' }]);
    expect(daysLeft('solitude', days, ['ana'], 'ana')).toEqual([{ n: null, label: 'Unlimited' }]);
    expect(daysLeft('alta', [], [], null)).toEqual([{ n: 7, label: 'each (no crew yet)' }]);
  });
});
