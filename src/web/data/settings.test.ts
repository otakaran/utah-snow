import { describe, expect, it } from 'vitest';
import { baseInfo, checkCustomBase, crewIdsFor, decodeCrew, units } from './settings.ts';

describe('settings', () => {
  it('falls back to defaults when storage is unavailable', () => {
    expect(units.value).toBe('imperial');
    expect(baseInfo.value).toMatchObject({ id: 'cottonwood-heights', label: 'Cottonwood Heights' });
    expect(crewIdsFor('2027-01-05')).toBeNull();
  });

  it("reads the crew per date, the old single-day value as that day's choice", () => {
    expect(decodeCrew({ date: '2027-01-05', ids: ['a', 3, 'b'] })).toEqual({ '2027-01-05': ['a', 'b'] });
    expect(decodeCrew({ '2027-01-05': ['a'], '2027-01-06': [], junk: ['x'], '2027-01-07': 'a' })).toEqual({
      '2027-01-05': ['a'],
      '2027-01-06': [],
    });
    expect(decodeCrew('a')).toBeUndefined();
  });

  it('accepts a custom base only inside the Wasatch bounds, rounded to 3 dp', () => {
    expect(checkCustomBase(40.76084, -111.89104, ' Hotel ')).toEqual({ lat: 40.761, lon: -111.891, label: 'Hotel' });
    expect(checkCustomBase(40.29, -111.9, 'South')).toBeNull();
    expect(checkCustomBase(40.7, -112.21, 'West')).toBeNull();
    expect(checkCustomBase(41.4, -111.2, 'Corner')).not.toBeNull();
    expect(checkCustomBase(40.2996, -111.9, 'Edge')).toEqual({ lat: 40.3, lon: -111.9, label: 'Edge' }); // as /api/drive
    expect(checkCustomBase(40.7, -111.9, '')).toBeNull();
    expect(checkCustomBase(40.7, -111.9, 'x'.repeat(31))).toBeNull();
  });
});
