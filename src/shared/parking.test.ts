import { describe, expect, it } from 'vitest';
import { TRIP } from '../../config/ikon.ts';
import { CAR_SLOTS, carOf, inSpans, nextRelease, parkingCal, priceText, weekday } from './parking.ts';
import { addDays } from './time.ts';

// Appendix C.7, one expectation per table row, checked on every trip date.
interface Row {
  alta: boolean;
  brighton: boolean;
  solitude: boolean;
  busy: boolean; // Snowbird tier Fri–Sun+Hol, Snowbasin Earl's A–E
  night: boolean;
}
const WEEKEND = { alta: true, brighton: true, solitude: true, busy: true };

// Brighton night riding: Fri-Sun as posted on 2026-12-07 (config/resorts.ts), never Dec 24, 25 or 31.
const nightOn = (date: string, dow: number): boolean =>
  (dow === 5 || dow === 6 || dow === 0) && !['2026-12-24', '2026-12-25', '2026-12-31'].includes(date);

function expected(date: string): Row {
  const dow = weekday(date);
  const night = nightOn(date, dow);
  if (date >= '2026-12-27' && date <= '2027-01-03') return { ...WEEKEND, night };
  if (dow === 5 || dow === 6 || dow === 0 || date === '2027-01-18') return { ...WEEKEND, night };
  if (date === '2027-01-19') return { alta: false, brighton: true, solitude: false, busy: false, night };
  return { alta: false, brighton: false, solitude: false, busy: false, night };
}

function tripDates(): string[] {
  const out: string[] = [];
  for (let d: string = TRIP.start; d <= TRIP.end; d = addDays(d, 1)) out.push(d);
  return out;
}

describe('parkingCal (Appendix C.7)', () => {
  it('matches every row of the C.7 table on every trip date', () => {
    const dates = tripDates();
    expect(dates).toHaveLength(TRIP.days);
    for (const date of dates) {
      const want = expected(date);
      const got: Row = {
        alta: parkingCal('alta', date).required,
        brighton: parkingCal('brighton', date).required,
        solitude: parkingCal('solitude', date).required,
        busy: parkingCal('snowbird', date).busy,
        night: parkingCal('brighton', date).nightRiding === true,
      };
      expect({ date, ...got }).toEqual({ date, ...want });
      expect(parkingCal('snowbasin', date).busy).toBe(want.busy);
      expect(parkingCal('deer-valley', date)).toMatchObject({ required: false, liftReservation: true });
      expect(parkingCal('snowbird', date).required).toBe(false);
    }
  });

  it('marks weekday busy days of the resorts without published holidays as assumed (†)', () => {
    expect(parkingCal('snowbird', '2027-01-18')).toMatchObject({ busy: true, assumedHoliday: true });
    expect(parkingCal('snowbasin', '2026-12-29').summary).toContain('†');
    expect(parkingCal('snowbird', '2027-01-09')).toMatchObject({ busy: true, assumedHoliday: false });
    expect(parkingCal('alta', '2027-01-18').assumedHoliday).toBe(false);
  });

  it('carries window, price, booking link and cancel time', () => {
    expect(parkingCal('alta', '2027-01-09')).toMatchObject({
      window: '08:00–13:00',
      priceUsd: 25,
      book: 'https://reserve.altaparking.com/',
      cancelBy: '08:00',
      summary: 'Reservation required 8:00 AM–1:00 PM · $25', // clock times print in 12 h form
    });
    expect(parkingCal('alta', '2027-01-12')).toMatchObject({ window: null, priceUsd: null });
    expect(parkingCal('solitude', '2027-01-08').summary).toBe(
      'Reservation required before 11:00 AM · $35 (1–3 in car) / free (4+)',
    );
    expect(parkingCal('deer-valley', '2027-01-12')).toMatchObject({
      book: 'https://account.ikonpass.com/en/login',
      cancelBy: '11:00',
    });
  });

  it('Alta: an Early Morning reservation before 08:00 every day from Dec 11 (parking#02)', () => {
    const weekday = parkingCal('alta', '2027-01-12');
    expect(weekday.summary).toBe('No reservation after 8:00 AM · free');
    expect(weekday.notes.join(' ')).toContain(
      'Before 8:00 AM: Early Morning reservation $15 (6:00 AM–8:00 AM; cancel by 6:00 AM)',
    );
    expect(parkingCal('alta', '2027-01-09').notes.join(' ')).toContain('Early Morning reservation $25');
    expect(parkingCal('alta', '2026-12-08').notes.join(' ')).not.toMatch(/Early/);
    expect(parkingCal('alta', '2026-12-08').summary).toBe('No reservation needed · free');
    expect(parkingCal('alta', '2026-12-08').notes.join(' ')).not.toMatch(/Fines/); // live check 2026-12-08
    expect(parkingCal('alta', '2027-01-09').notes.join(' ')).toMatch(/Fines: no-res/);
  });

  it('Snowbird: Wasatch Parking from $30, cancel by 07:00, carpool spots (parking#03)', () => {
    const p = parkingCal('snowbird', '2027-01-12');
    expect(p.book).toBe('https://snowbird.wasatchparking.com/');
    expect(p.notes.join(' ')).not.toMatch(/ParkWhiz/);
    expect(p.notes.join(' ')).toContain('from $30, varies by date and lot; cancel by 7:00 AM');
    expect(p.notes.join(' ')).toMatch(/3\+ in the car: carpool-only/);
  });

  it('Brighton: the preferred midweek spot and the Dec 4 - Apr 18 season (parking#05)', () => {
    expect(parkingCal('brighton', '2027-01-05').notes.join(' ')).toMatch(/Preferred midweek/);
    expect(parkingCal('brighton', '2027-01-09').notes.join(' ')).not.toMatch(/Preferred midweek/);
    expect(parkingCal('brighton', '2026-11-27').required).toBe(false);
  });

  it('Solitude: free after 11:00 only on reservation days (parking#07)', () => {
    expect(parkingCal('solitude', '2027-01-12').notes.join(' ')).not.toMatch(/free after 11/);
    expect(parkingCal('solitude', '2027-01-09').notes.join(' ')).toMatch(/free after 11/);
  });

  it('Deer Valley: sold-out dates, overflow parking, the no-reservation ladder (parking#01, #08, #09)', () => {
    const sold = parkingCal('deer-valley', '2026-12-30');
    expect(sold.soldOut).toBe(true);
    expect(sold.notes.join(' ')).toMatch(/sold out \(deervalley\.com, Dec 6\): cancellations only/i);
    const open = parkingCal('deer-valley', '2026-12-28');
    expect(open.soldOut).toBe(false);
    expect(open.notes.join(' ')).not.toMatch(/sold out|baseline|unpublished/i);
    expect(open.notes.join(' ')).toMatch(/Richardson Flat/);
    const jan = parkingCal('deer-valley', '2027-01-12').notes.join(' ');
    expect(jan).toMatch(/Without a reservation: 1st grace/);
    expect(jan).not.toMatch(/No-shows: 1st grace/);
    expect(jan).toContain('Late cancel or no-show: penalty (cancel by 11:00 AM)');
  });

  it('nextRelease: the next weekly drop only, in Denver time (parking#04)', () => {
    const mon = Date.parse('2026-12-07T07:00:00Z'); // Mon Dec 7 00:00 MST
    expect(nextRelease('alta', mon)).toBe(Date.parse('2026-12-13T22:00:00Z')); // Sun 15:00 MST
    expect(nextRelease('brighton', mon)).toBe(Date.parse('2026-12-08T01:00:00Z')); // Mon 18:00 MST, same day
    expect(nextRelease('brighton', Date.parse('2026-12-08T01:00:00Z'))).toBe(Date.parse('2026-12-15T01:00:00Z'));
    expect(nextRelease('solitude', mon)).toBe(Date.parse('2026-12-14T01:00:00Z')); // Sun 18:00 MST
    expect(nextRelease('snowbird', mon)).toBeNull();
  });

  it('car slots of per-car parking bookings', () => {
    expect(CAR_SLOTS.map(carOf)).toEqual([1, 2, 3]);
    expect(carOf('p1')).toBeNull();
  });

  it('honours seasons and exceptions outside the trip', () => {
    expect(parkingCal('alta', '2026-12-05').required).toBe(false); // a Saturday before the Alta season
    expect(parkingCal('brighton', '2026-12-25').required).toBe(false); // except
    expect(parkingCal('solitude', '2026-12-18').required).toBe(true); // explicit date
  });

  it('helpers: weekday, spans, prices', () => {
    expect(weekday('2026-12-27')).toBe(0);
    expect(weekday('2027-01-01')).toBe(5);
    expect(inSpans('2027-01-17', ['2027-01-16..2027-01-19'])).toBe(true);
    expect(inSpans('2027-01-20', ['2027-01-16..2027-01-19', '2027-02-15'])).toBe(false);
    expect(priceText(0)).toBe('free');
    expect(priceText(null)).toBe('free');
    expect(priceText({ '1-3': 25, '4+': 10 })).toBe('$25 (1–3 in car) / $10 (4+)');
  });
});
