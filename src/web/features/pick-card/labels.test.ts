import { describe, expect, it } from 'vitest';
import type { CapDay } from '../../../shared/caps.ts';
import { zonedToUtc } from '../../../shared/time.ts';
import { crewIdsFor, setCrewFor } from '../../data/settings.ts';
import {
  altReason,
  chipDate,
  crewHeading,
  crewNames,
  memberCosts,
  modeLabel,
  overnightCaption,
  peakShares,
  pickFlag,
  scoreExplainer,
  scoreText,
  snowQty,
  wallReason,
} from './labels.ts';

const at = (local: string): number => zonedToUtc(local) ?? Number.NaN;

describe('mode-aware labels', () => {
  it("names tomorrow's run in the band and keeps one 'Trip over' after the trip", () => {
    const crew = { mode: 'tomorrow', scope: 'crew', date: '2026-12-28' } as const;
    expect(modeLabel(crew, at('2026-12-27 17:00'))).toEqual({
      long: "Tomorrow's pick · Mon, Dec 28",
      short: 'Tomorrow · Mon, Dec 28',
    });
    expect(modeLabel({ ...crew, scope: 'me' }, at('2026-12-27 17:00')).long).toBe('My pick tomorrow · Mon, Dec 28');
    expect(modeLabel({ mode: 'today', scope: 'crew', date: '2027-01-05' }, at('2027-01-05 07:00')).long).toBe(
      "Today's pick · Tue, Jan 5",
    );
    expect(modeLabel({ mode: 'post', scope: 'crew', date: '2027-02-01' }, at('2027-02-01 07:00')).long).not.toMatch(
      /Trip over/,
    );
  });

  it('shortens a reason for the wall by leaving out its parentheticals', () => {
    expect(wallReason('0″ overnight (resort report 6:10 AM), 5″ in 24 h')).toBe('0″ overnight, 5″ in 24 h');
    expect(wallReason('Spends 1 Alta/Snowbird day (crew min 7 → 6): 13″ ≥ save-threshold 2.4″')).toBe(
      'Spends 1 Alta/Snowbird day: 13″ ≥ save-threshold 2.4″',
    );
    expect(wallReason('No Solitude parking reservation → UTA 972 (free with Ikon) (−1.5)')).toBe(
      'No Solitude parking reservation → UTA 972',
    );
  });

  it("heads the crew chips with the shown day: a Dec 27 preview is never 'Going today'", () => {
    expect(crewHeading({ mode: 'preview', date: '2026-12-27' })).toBe('Crew for the Dec 27 preview');
    expect(crewHeading({ mode: 'tomorrow', date: '2026-12-27' })).toBe('Going tomorrow');
    expect(crewHeading({ mode: 'today', date: '2027-01-05' })).toBe('Going today');
  });

  it("flags a preview as 'Preview pick', never today's (pick#12)", () => {
    expect(pickFlag('preview')).toBe('Preview pick');
    expect(pickFlag('today')).toBe("Today's pick");
  });

  it("captions this morning's report 'Last night' after the 16:00 board clear (pick#07)", () => {
    expect(overnightCaption(at('2027-01-05 07:00'))).toBe('Overnight');
    expect(overnightCaption(at('2027-01-05 15:59'))).toBe('Overnight');
    expect(overnightCaption(at('2027-01-05 21:00'))).toBe('Last night');
    expect(overnightCaption(at('2027-01-05 23:59'))).toBe('Last night');
  });

  it('explains the score with the STRATEGY tiers (pick#09)', () => {
    const line = scoreExplainer('imperial');
    expect(line).toContain('Quiet < 3″, Soft 3–6″, Good 6–10″, Deep 10″+');
    expect(scoreExplainer('metric')).toContain('Deep 25 cm+');
  });

  it("edits tomorrow's crew from the evening card without touching today's, read back the next morning (pick#15)", () => {
    const evening = at('2027-01-05 21:00');
    const date = chipDate({ mode: 'tomorrow', date: '2027-01-06' }, evening);
    expect(date).toBe('2027-01-06');
    expect(chipDate({ mode: 'today', date: '2027-01-05' }, evening)).toBe('2027-01-05');
    expect(chipDate({ mode: 'preview', date: '2026-12-27' }, at('2026-12-07 09:00'))).toBe('2026-12-07');
    setCrewFor('2027-01-05', ['ana', 'eva'], '2027-01-05'); // today's crew, chosen this morning
    setCrewFor(date, ['ana'], '2027-01-05');
    expect(crewIdsFor('2027-01-06')).toEqual(['ana']); // what the 07:00 pick on Jan 6 reads
    expect(crewIdsFor('2027-01-05')).toEqual(['ana', 'eva']); // review 2026-12-08: today's stays as chosen
    setCrewFor('2027-01-07', ['eva'], '2027-01-06'); // next day: the Jan 5 entry is trimmed
    expect(crewIdsFor('2027-01-05')).toBeNull();
    expect(crewIdsFor('2027-01-06')).toEqual(['ana']);
    setCrewFor('2027-01-06', null, '2027-01-06');
    setCrewFor('2027-01-07', null, '2027-01-06');
  });
});

describe('altReason', () => {
  it('prefers a scored effect, then the day cost, then the first reason', () => {
    const snow = '12″ overnight (resort report 5:45 AM)';
    const cost = 'Spends 1 Alta/Snowbird day each (crew min 4 → 3): 12″ ≥ save-threshold 4.2″';
    const road = 'SR-210 closed for avalanche control, ETO 9:30 AM (−2)';
    expect(altReason([snow, cost, road])).toBe(road);
    expect(altReason([snow, cost])).toBe(cost);
    expect(altReason([snow])).toBe(snow);
    expect(altReason([])).toBe('');
  });
});

describe('memberCosts', () => {
  const ana = { id: 'ana', name: 'Ana', mode: 'ski' as const };
  const eva = { id: 'eva', name: 'Eva', mode: 'board' as const };
  const days: CapDay[] = [
    { personId: 'ana', date: '2026-12-27', resortId: 'alta', status: 'skied' },
    { personId: 'ana', date: '2026-12-28', resortId: 'alta-snowbird', status: 'planned' },
    { personId: 'ana', date: '2026-12-30', resortId: 'snowbird', status: 'planned' }, // the target day itself
  ];

  it('counts every other planned or skied day of the group, then spends one', () => {
    expect(memberCosts([ana, eva], days, 'alta-snowbird', '2026-12-30', 1)).toEqual([
      { id: 'ana', name: 'Ana', before: 5, after: 4 },
      { id: 'eva', name: 'Eva', before: 7, after: 6 },
    ]);
  });

  it('is empty for the unlimited group', () => {
    expect(memberCosts([ana], days, 'solitude', '2026-12-30', 0)).toEqual([]);
  });
});

describe('peakShares', () => {
  it('scales to the deepest night with a 6″ floor; a dry or unknown night is 0', () => {
    expect(peakShares([12, 6, 0, null])).toEqual([1, 0.5, 0, 0]);
    expect(peakShares([3, 1.5])).toEqual([0.5, 0.25]);
    expect(peakShares([0, 0, null])).toEqual([0, 0, 0]);
  });
});

describe('crewNames', () => {
  it('marks boarders and unknown modes, the mark kept on its name’s line', () => {
    const names = crewNames([
      { id: 'a', name: 'Ana', mode: 'ski' },
      { id: 'k', name: 'Kuba', mode: 'board' },
      { id: 'p', name: 'Petr', mode: 'unknown' },
    ]);
    expect(names).toBe('Ana, Kuba\u00a0(board), Petr\u00a0(ski/board?)');
  });
});

describe('scoreText and snowQty', () => {
  it('prints scores with a real minus and trims a trailing .0 from snow', () => {
    expect([scoreText(-0.34), scoreText(15.94), scoreText(-0.01), scoreText(2)]).toEqual([
      '−0.3',
      '15.9',
      '0.0',
      '2.0',
    ]);
    expect(snowQty(0, 'imperial')).toMatchObject({ value: '0', unit: '″', text: '0″' });
    expect(snowQty(1.04, 'imperial').text).toBe('1″');
    expect(snowQty(4.2, 'imperial').text).toBe('4.2″');
    expect(snowQty(14, 'imperial').text).toBe('14″');
    expect(snowQty(3, 'metric').text).toBe('8 cm');
    expect(snowQty(null, 'imperial').text).toBe('—');
  });
});
