import { describe, expect, it } from 'vitest';
import { carText, freeCarSlots, missingBookings, releaseHint, requiredHint } from './bookings-model.ts';

const CREW = ['Ana', 'Ben', 'Cal', 'Dee', 'Eve', 'Fay'].map((name, i) => ({ id: `p${i}`, name }));

describe('missingBookings per car (review critic#01)', () => {
  const days = CREW.map((p) => ({ personId: p.id, date: '2027-01-02', resortId: 'alta' as const }));

  it('six people at Alta need two cars; one booking still leaves car 2', () => {
    const none = missingBookings(CREW, days, [], '2026-12-07');
    expect(none.map((n) => n.personId)).toEqual(['*', '*2']);
    const one = missingBookings(
      CREW,
      days,
      [{ date: '2027-01-02', kind: 'alta-parking', personId: '*' }],
      '2026-12-07',
    );
    expect(one).toHaveLength(1);
    expect(one[0]).toMatchObject({ kind: 'alta-parking', personId: '*2', who: 'Ana, Ben, Cal, Dee, Eve, Fay' });
    expect(carText('*2')).toBe(' · car 2');
    expect(carText('*')).toBe('');
  });

  it('five people fit one car', () => {
    const one = missingBookings(CREW, days.slice(0, 5), [], '2026-12-07');
    expect(one.map((n) => [n.personId, n.car])).toEqual([['*', null]]);
  });

  it('counts recorded cars whatever their slot, and names the free car it still needs', () => {
    const car2 = [{ date: '2027-01-02', kind: 'alta-parking' as const, personId: '*2' }];
    expect(missingBookings(CREW, days.slice(0, 3), car2, '2026-12-07')).toEqual([]); // three people, one car booked
    const six = missingBookings(CREW, days, car2, '2026-12-07');
    expect(six.map((n) => [n.personId, n.car])).toEqual([['*', 1]]); // car 1 missing beside car 2: "car 1"
    expect(freeCarSlots(car2, '2027-01-02', 'alta-parking')).toEqual(['*', '*3']);
    expect(freeCarSlots(car2, '2027-01-03', 'alta-parking')).toEqual(['*', '*2', '*3']);
    expect(carText('*', true)).toBe(' · car 1');
  });
});

describe('releaseHint (review parking#04)', () => {
  const mon = Date.parse('2026-12-07T07:00:00Z'); // Mon Dec 7 00:00 MST

  it('names the next weekly release while it still comes before the day', () => {
    expect(releaseHint('alta-parking', '2027-01-02', mon)).toBe('next release Sun 3:00 PM MT');
    expect(releaseHint('brighton-parking', '2027-01-02', mon)).toBe('next release Mon 6:00 PM MT');
    expect(releaseHint('alta-parking', '2026-12-12', mon)).toBeNull(); // Sat before that Sunday
    expect(releaseHint('dv-lift', '2027-01-02', mon)).toBeNull();
    expect(releaseHint('snowbird-parking', '2027-01-02', mon)).toBeNull();
  });
});

describe('requiredHint', () => {
  it('says a sold-out Deer Valley date is sold out (review parking#01)', () => {
    expect(requiredHint('dv-lift', '2026-12-30')).toBe('Sold out – watch Ikon for cancellations');
    expect(requiredHint('dv-lift', '2026-12-28')).toBe('Required every day');
    const need = missingBookings(
      [{ id: 'p1', name: 'Ana' }],
      [{ personId: 'p1', date: '2026-12-30', resortId: 'deer-valley' }],
      [],
      '2026-12-07',
    );
    expect(need.map((n) => n.hint)).toEqual(['Sold out – watch Ikon for cancellations']);
  });
});
