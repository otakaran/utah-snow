import { describe, expect, it } from 'vitest';
import { missingBookings, requiredHint } from './bookings-model.ts';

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
