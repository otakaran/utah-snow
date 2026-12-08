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
  scheduled?: number;
  list?: LiftStatus[];
  reportAt?: string | null;
  alerts?: string[];
  alertsAt?: (string | null)[];
}

/** A resort block fetched `ageMin` before `now` (stale after 60 min). */
function block(s: Shape, now: number, ageMin = 5): Block<Partial<ResortSnapshot>> {
  const ok = isoUtc(now - ageMin * MIN);
  const lifts = { open: s.open ?? 0, hold: s.hold ?? 0, scheduled: s.scheduled ?? 0, total: 9, list: s.list ?? [] };
  const snow = { reportAt: s.reportAt ?? null } as ResortSnapshot['snow'];
  return {
    data: { season: s.season, lifts, snow, alerts: s.alerts ?? [], ...(s.alertsAt ? { alertsAt: s.alertsAt } : {}) },
    meta: { source: 'resort:x', fetchedAt: ok, okAt: ok, asOf: ok, status: 'ok', failCount: 0, staleAfterMin: 60 },
  };
}

const MORNING = ['05:30', '07:30', '08:59', '09:05', '09:40', '09:50', '12:00'] as const;

/** The word at each time on Thu Jan 7 2027; `shape` may change with the clock (lifts flipping open). */
function words(id: ResortId, shape: Shape | ((hm: string) => Shape), times: readonly string[] = MORNING): string[] {
  return times.map((hm) => {
    const now = at(`2027-01-07 ${hm}`);
    const w = resortWord(block(typeof shape === 'function' ? shape(hm) : shape, now), id, now);
    return `${hm} ${w.word}/${w.tone}${w.hedge ? '?' : ''}`;
  });
}

describe('resortWord: one clock-aware word for the briefing card and the resort head', () => {
  // Review 2026-12-08: a routine report save turned Brighton red from 06:10 and again from 09:00.
  it("Brighton's all-Closed rows with a 06:10 report: Opens, then amber for 45 min, red only after that", () => {
    const closed = { season: 'closed-for-day' as const, list: [row('closed', '09:00', '16:00')] };
    expect(words('brighton', { ...closed, reportAt: '2027-01-07T06:10:00-07:00' })).toEqual([
      '05:30 Opens 9:00 AM/off',
      '07:30 Opens 9:00 AM/off',
      '08:59 Opens 9:00 AM/off',
      '09:05 Holds/warn?',
      '09:40 Holds/warn?',
      '09:50 Closed today/bad?',
      '12:00 Closed today/bad?',
    ]);
  });

  it('Alta the morning after a day no lift ran (its report stamp is page time): never red before first chair', () => {
    const closed = { season: 'closed-for-day' as const, list: [row('closed', '09:15', '16:30')] };
    expect(words('alta', { ...closed, reportAt: '2027-01-07T05:10:00-07:00' })).toEqual([
      '05:30 Opens 9:15 AM/off',
      '07:30 Opens 9:15 AM/off',
      '08:59 Opens 9:15 AM/off',
      '09:05 Opens 9:15 AM/off',
      '09:40 Holds/warn?',
      '09:50 Holds/warn?',
      '12:00 Closed today/bad?',
    ]);
  });

  it("Snowbird's 'expected' rows never read green Open while nothing turns", () => {
    const list = [row('scheduled', '09:00', '15:45'), row('scheduled', '09:00', '16:30')];
    const w = words('snowbird', { season: 'open', scheduled: 5, list });
    expect(w.slice(0, 3)).toEqual(['05:30 Opens 9:00 AM/off', '07:30 Opens 9:00 AM/off', '08:59 Opens 9:00 AM/off']);
    expect(w.slice(3).every((x) => x.includes('Holds/warn'))).toBe(true);
  });

  it('a closure banner stamped 06:30 today reads red from then on, before and after first chair', () => {
    const closed = { season: 'closed-for-day' as const, list: [row('closed', '09:00', '16:00')] };
    const text = ['Brighton will not open today due to high winds.'];
    const banner = (hm: string): Shape =>
      hm < '06:30' ? closed : { ...closed, alerts: text, alertsAt: ['2027-01-07T06:30:00-07:00'] };
    const w = words('brighton', banner);
    expect(w[0]).toBe('05:30 Opens 9:00 AM/off');
    expect(w.slice(1).every((x) => x.endsWith('Closed today/bad?'))).toBe(true);
  });

  // Re-check 2026-12-08: yesterday's banner still up read red from 00:10 (the gate looked at the fetch, not the post).
  it('a banner without its own stamp from today never turns the word red before first chair', () => {
    const closed = { season: 'closed-for-day' as const, list: [row('closed', '09:00', '16:00')] };
    const alerts = ['The resort is closed today due to high winds.'];
    const before = ['05:30', '07:30', '08:59'];
    expect(words('brighton', { ...closed, alerts }, before).every((x) => x.includes('Opens'))).toBe(true); // no stamp
    const yesterday = { ...closed, alerts, alertsAt: ['2027-01-06T10:00:00-07:00'] };
    expect(words('brighton', yesterday, ['00:10', ...before]).every((x) => x.includes('Opens'))).toBe(true);
    expect(words('brighton', { ...closed, alerts }, ['09:05', '09:50'])).toEqual([
      '09:05 Holds/warn?', // the lift rule decides in the day
      '09:50 Closed today/bad?',
    ]);
  });

  it('a normal day: lifts flip open at 09:07', () => {
    const list = [row('scheduled', '09:00', '16:00')];
    const opened = [row('open', '09:00', '16:00')];
    const flip = (hm: string): Shape =>
      hm < '09:07' ? { season: 'open', scheduled: 6, list } : { season: 'open', open: 6, list: opened };
    expect(words('brighton', flip).slice(2)).toEqual([
      '08:59 Opens 9:00 AM/off',
      '09:05 Holds/warn?',
      '09:40 Open/ok?',
      '09:50 Open/ok?',
      '12:00 Open/ok?',
    ]);
    const mixed = [row('open', '09:00', '16:00'), row('hold', '09:00', '16:00')];
    expect(words('snowbird', { season: 'open', open: 1, hold: 1, list: mixed }, ['12:00'])).toEqual([
      '12:00 Holds/warn?',
    ]);
  });

  // Live 2026-12-08: Brighton's feed zeroed its counts while resortStatus read Closed, over six Scheduled lifts, and
  // the word read red Closed today from 09:45. Red comes from the lifts' own statuses, never from a count.
  it('reads the lift list, not the counts: red only when every listed lift is closed', () => {
    const [c, s, o] = [
      row('closed', '09:00', '16:00'),
      row('scheduled', '09:00', '16:00'),
      row('open', '09:00', '16:00'),
    ];
    const cases: [string, Shape, string[]][] = [
      ['all closed', { season: 'open', list: [c, c] }, ['Holds/warn?', 'Closed today/bad?', 'Closed today/bad?']],
      ['all scheduled', { season: 'open', list: [s, s] }, ['Holds/warn?', 'Holds/warn?', 'Holds/warn?']],
      ['a mix', { season: 'open', list: [c, s, c] }, ['Holds/warn?', 'Holds/warn?', 'Holds/warn?']],
      ['one open', { season: 'open', open: 1, list: [c, o, s] }, ['Open/ok?', 'Open/ok?', 'Open/ok?']],
      ['counts, no list', { season: 'open', open: 2 }, ['Open/ok?', 'Open/ok?', 'Open/ok?']],
      ['zero counts, no list', { season: 'closed-for-day' }, ['Holds/warn?', 'Holds/warn?', 'Holds/warn?']],
      ['list, zero counts', { season: 'open', list: [c, s, s] }, ['Holds/warn?', 'Holds/warn?', 'Holds/warn?']],
      ['stale open count', { season: 'open', open: 5, list: [s, c] }, ['Holds/warn?', 'Holds/warn?', 'Holds/warn?']],
      ['list open, zero count', { season: 'open', list: [o, c] }, ['Open/ok?', 'Open/ok?', 'Open/ok?']],
    ];
    for (const [name, shape, want] of cases) {
      const got = words('brighton', shape, ['09:05', '09:50', '12:00']).map((x) => x.slice(6));
      expect(got, name).toEqual(want);
    }
  });

  it('after last chair every row habit reads Closed for the day; Brighton night riding reads Open', () => {
    const evening = ['16:31', '23:15'];
    expect(words('snowbasin', { season: 'open', open: 5, list: [row('open', '09:00', '16:00')] }, evening)).toEqual([
      '16:31 Closed for the day/off',
      '23:15 Closed for the day/off',
    ]);
    const night = { season: 'open' as const, open: 3, list: [row('open', '16:00', '21:00')] };
    const fri = at('2027-01-08 19:30');
    expect(resortWord(block(night, fri), 'brighton', fri)).toEqual({ tone: 'ok', word: 'Open', hedge: true });
    const tue = at('2027-01-05 19:30');
    expect(resortWord(block(night, tue), 'brighton', tue).word).toBe('Closed for the day');
  });

  it("a single lift's closure stamped today is not a resort closure", () => {
    const now = at('2027-01-07 07:30');
    const stamp = ['2027-01-07T06:00:00-07:00'];
    const lift = { season: 'closed-for-day' as const, alerts: ['Collins is closed today.'], alertsAt: stamp };
    expect(resortWord(block(lift, now), 'alta', now).word).toBe('Opens 9:15 AM');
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
