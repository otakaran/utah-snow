import { describe, expect, it } from 'vitest';
import { isoUtc, MIN } from '../../../shared/time.ts';
import { SIGNS_FAIL_MIN, SIGNS_WARN_MIN, udotHealth } from './udot.ts';

const NOW = Date.parse('2026-12-08T04:00:00Z');
const row = (mode: string, ageMin: number | null, reason: string | null = null) => ({
  mode,
  reason,
  signsAt: ageMin === null ? null : isoUtc(NOW - ageMin * MIN),
});

describe('udotHealth', () => {
  it('a fresh keyed run is quiet; before the first run the configured mode shows and nothing is judged', () => {
    const ok = udotHealth(row('keyed', 12), NOW - 2 * MIN, NOW, true);
    expect(ok).toEqual({
      block: {
        mode: 'keyed',
        reason: null,
        signsAt: '2026-12-08T03:48:00.000Z',
        signsSeenAt: null,
        ranAt: '2026-12-08T03:58:00.000Z',
        signsAgeMin: 12,
      },
      warnings: [],
      failures: [],
    });
    expect(udotHealth(null, null, NOW, false)).toMatchObject({
      block: { mode: 'keyless' },
      warnings: [],
      failures: [],
    });
    expect(udotHealth(null, null, NOW, true).block.mode).toBe('keyed');
  });

  it('a key fallback warns with its reason; a frozen canary warns past 3 h and fails past 6 h', () => {
    const fb = udotHealth(row('keyed-fallback', 5, 'messagesigns 400'), NOW, NOW, true);
    expect([fb.warnings, fb.failures]).toEqual([['udot:keyed-fallback(messagesigns 400)'], []]);
    expect(udotHealth(row('keyless', SIGNS_WARN_MIN), NOW, NOW, false).warnings).toEqual([]);
    expect(udotHealth(row('keyless', SIGNS_WARN_MIN + 1), NOW, NOW, false).warnings).toEqual(['udot-signs:181m']);
    const frozen = udotHealth(row('keyed', 30 * 24 * 60), NOW, NOW, true); // the November month
    expect([frozen.warnings, frozen.failures]).toEqual([[], ['udot-signs:43200m']]);
    expect(udotHealth(row('keyed', SIGNS_FAIL_MIN), NOW, NOW, true).failures).toEqual([]);
    expect(udotHealth(row('keyed', null), NOW, NOW, true).failures).toEqual(['udot-signs:none']);
  });

  it('signs not observed in a complete pull for over 60 min warn (the rows then ignore carried sign text)', () => {
    const seen = (min: number | null) => ({
      ...row('keyless', 10),
      signsSeenAt: min === null ? null : isoUtc(NOW - min * MIN),
    });
    expect(udotHealth(seen(60), NOW, NOW, false).warnings).toEqual([]);
    expect(udotHealth(seen(61), NOW, NOW, false).warnings).toEqual(['udot-signs:unseen 61m']);
    expect(udotHealth(seen(null), NOW, NOW, false).warnings).toEqual(['udot-signs:unseen']);
    const partial = { ...row('keyed', 10), signsSeenAt: isoUtc(NOW - 61 * MIN), signsMissing: 12 };
    expect(udotHealth(partial, NOW, NOW, true).warnings).toEqual(['udot-signs:missing 12', 'udot-signs:unseen 61m']);
  });
});
