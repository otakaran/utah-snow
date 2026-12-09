import { describe, expect, it } from 'vitest';
import { SIGN_NAMES } from '../../config/roads.ts';
import { signNameDiff } from './udot-signs.ts';

const live = Object.entries(SIGN_NAMES).map(([alias, name], i) => ({ id: String(6513 + i), name, alias }));

describe('signNameDiff', () => {
  it('re-issued ids with unchanged names are only listed as moved', () => {
    const d = signNameDiff(live);
    expect(d.missing).toEqual([]);
    expect(d.moved).toHaveLength(live.length);
    expect(d.moved).toContain(`6019→${live.find((r) => r.alias === '6019')?.id}`);
  });

  it('a configured name missing from the list is reported with the nearest live names', () => {
    const renamed = live.map((r) => (r.alias === '6019' ? { ...r, name: '6200 S / SR-190 @ 3200 E, HOLLADAY' } : r));
    const d = signNameDiff(renamed);
    expect(d.missing).toHaveLength(1);
    expect(d.missing[0]).toMatch(/^sign 6019 "6200 S \/ SR-190 @ 3200 E, HDY" is not in the list; nearest: "6200 S/);
  });
});
