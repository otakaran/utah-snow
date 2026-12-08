import { describe, expect, it } from 'vitest';
import { isoUtc, MIN, zonedToUtc } from '../../shared/time.ts';
import type { Block, LiftState, LiftStatus, ResortId, ResortSnapshot } from '../../shared/types.ts';
import { resortFreshWord, resortWord } from './status.ts';

describe('resortFreshWord', () => {
  it('says Pre-season for a grey badge of a pre-season resort and keeps every other word', () => {
    expect(resortFreshWord('grey', 'preseason')).toBe('Pre-season');
    expect(resortFreshWord('red', 'preseason')).toBeUndefined(); // a failed source still reads Down
    expect(resortFreshWord('grey', 'open')).toBeUndefined();
    expect(resortFreshWord(null, undefined)).toBeUndefined();
  });
});

const at = (local: string): number => zonedToUtc(local) ?? Number.NaN;
const row = (state: LiftState, opensAt: string, closesAt: string): LiftStatus => ({
  ...{ id: `${state}-${opensAt}-${closesAt}`, name: 'L', raw: state, state, opensAt, closesAt },
});

interface Shape {
  season: ResortSnapshot['season'];
  open?: number;
  hold?: number;
  list?: LiftStatus[];
  reportAt?: string | null;
}

/** A resort block fetched `ageMin` before `now` (stale after 60 min). */
function block(s: Shape, now: number, ageMin = 5): Block<Partial<ResortSnapshot>> {
  const ok = isoUtc(now - ageMin * MIN);
  const lifts = { open: s.open ?? 0, hold: s.hold ?? 0, scheduled: 0, total: 9, list: s.list ?? [] };
  return {
    data: { season: s.season, lifts, snow: { reportAt: s.reportAt ?? null } as ResortSnapshot['snow'] },
    meta: { source: 'resort:x', fetchedAt: ok, okAt: ok, asOf: ok, status: 'ok', failCount: 0, staleAfterMin: 60 },
  };
}

const TIMES = ['05:30', '09:14', '09:15', '12:00', '16:31', '23:15'] as const;

/** The word at each of TIMES on Tue Jan 5 2027 (or `date`). */
function words(id: ResortId, s: Shape, date = '2027-01-05'): string[] {
  return TIMES.map((hm) => {
    const now = at(`${date} ${hm}`);
    const w = resortWord(block(s, now), id, now);
    return `${w.word}/${w.tone}${w.hedge ? '?' : ''}`;
  });
}

describe('resortWord: one clock-aware word for the briefing card and the resort head', () => {
  it('Alta all closed overnight (09:15 first chair): Opens, then Closed today only inside the lift day', () => {
    const list = [row('closed', '09:15', '16:30')];
    expect(words('alta', { season: 'closed-for-day', list, reportAt: '2027-01-04T22:10:00-07:00' })).toEqual([
      'Opens 9:15 AM/off',
      'Opens 9:15 AM/off',
      'Closed today/bad?',
      'Closed today/bad?',
      'Closed for the day/off',
      'Closed for the day/off',
    ]);
  });

  it("MtnPowder's nightly all-closed feed reads Opens before first chair, never red", () => {
    const list = [row('closed', '09:00', '16:00')];
    const w = words('solitude', { season: 'closed-for-day', list, reportAt: '2027-01-04T15:30:00-07:00' });
    expect(w).toEqual([
      'Opens 9:00 AM/off',
      'Closed today/bad?', // inside the lift day an all-closed list is news
      'Closed today/bad?',
      'Closed today/bad?',
      'Closed for the day/off',
      'Closed for the day/off',
    ]);
  });

  it("Snowbird's 'expected' lifts overnight: Opens before, Open in the day, Closed for the day at night", () => {
    const list = [row('scheduled', '09:00', '15:45'), row('scheduled', '09:00', '17:00')];
    expect(words('snowbird', { season: 'open', list })).toEqual([
      'Opens 9:00 AM/off',
      'Open/ok?',
      'Open/ok?',
      'Open/ok?',
      'Open/ok?', // Chickadee runs to 17:00
      'Closed for the day/off',
    ]);
    expect(words('snowbird', { season: 'open', open: 3, hold: 2, list })[3]).toBe('Holds/warn?');
  });

  it('Snowbasin keeps 5 stale open rows overnight: still Closed for the day after last chair', () => {
    const list = [row('open', '09:00', '16:00')];
    expect(words('snowbasin', { season: 'open', open: 5, list }).slice(4)).toEqual([
      'Closed for the day/off',
      'Closed for the day/off',
    ]);
  });

  it('Brighton night riding: Open on a Friday at 19:30, Closed for the day on a Tuesday', () => {
    const night = { season: 'open' as const, open: 3, list: [row('open', '16:00', '21:00')] };
    const fri = at('2027-01-08 19:30');
    expect(resortWord(block(night, fri), 'brighton', fri)).toEqual({ tone: 'ok', word: 'Open', hedge: true });
    const tue = at('2027-01-05 19:30');
    expect(resortWord(block(night, tue), 'brighton', tue).word).toBe('Closed for the day');
  });

  it('a closure posted today after 05:00 on a fresh row reads red before first chair', () => {
    const now = at('2027-01-05 06:30');
    const posted = { season: 'closed-for-day' as const, reportAt: '2027-01-05T06:10:00-07:00' };
    expect(resortWord(block(posted, now), 'alta', now)).toEqual({ tone: 'bad', word: 'Closed today', hedge: true });
    const early = { ...posted, reportAt: '2027-01-05T04:50:00-07:00' };
    expect(resortWord(block(early, now), 'alta', now).word).toBe('Opens 9:15 AM');
    expect(resortWord(block(posted, now, 90), 'alta', now).word).toBe('Opens 9:15 AM'); // not fresh
    const later = { ...posted, reportAt: '2027-01-05T22:10:00-07:00' }; // a stamp ahead of the clock is no news
    expect(resortWord(block(later, now), 'alta', now).word).toBe('Opens 9:15 AM');
  });

  // Known trade-off of the owner's rule, pinned so a real morning can confirm or refute it (review daystate#00):
  // an all-closed overnight feed whose routine morning report lands after 05:00 also reads red before first chair.
  it('KNOWN: a routine 05:40 report on an all-closed overnight feed reads Closed today at 06:30', () => {
    const now = at('2027-01-05 06:30');
    const routine = { season: 'closed-for-day' as const, reportAt: '2027-01-05T05:40:00-07:00' };
    expect(resortWord(block(routine, now), 'brighton', now).word).toBe('Closed today');
  });

  it('hedges by phase, not tone: a stale row hedges in the day, never after last chair', () => {
    const s = { season: 'closed-for-day' as const };
    const noon = at('2027-01-05 12:00');
    expect(resortWord(block(s, noon, 200), 'alta', noon).hedge).toBe(true);
    const night = at('2027-01-05 23:15');
    expect(resortWord(block(s, night, 200), 'alta', night)).toEqual({
      tone: 'off',
      word: 'Closed for the day',
      hedge: false,
    });
  });

  it('keeps the season words for rows without a season', () => {
    const now = at('2027-01-05 12:00');
    expect(resortWord(undefined, 'alta', now)).toEqual({ tone: 'off', word: 'No report', hedge: false });
    expect(resortWord(block({ season: 'preseason' }, now), 'alta', now).word).toBe('Pre-season');
    expect(resortWord(block({ season: 'unknown' }, now), 'alta', now).word).toBe('Unknown');
  });
});
