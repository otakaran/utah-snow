import { describe, expect, it } from 'vitest';
import { CAM_BY_ID, HEROES } from '../../../../config/cams/index.ts';
import { CORRIDORS } from '../../../../config/roads.ts';
import { WALL_PINNED, WALL_YT_FIRST } from '../../../../config/wall.ts';
import type { CamDef } from '../../../shared/types.ts';
import { WALL_SETS } from '../../router.ts';
import {
  nightCams,
  nightStakes,
  ownRoadIds,
  pageCount,
  pageOf,
  roadFill,
  setCams,
  stepSet,
  topUp,
  upFirst,
  wallPage,
  wxSequence,
  ytOrder,
} from './rotation.ts';

const ids = (list: readonly { id: string }[]) => list.map((c) => c.id);

// 2026-12-07 review: filtering the list by the featured cam moved every page boundary each featured turn.
describe('wallPage', () => {
  const cams = (s: string) => s.split('').map((id) => ({ id }) as CamDef);
  const list = cams('abcdefghijkl'); // 12 cams: pages abcde, fghij, klabc
  const page = (n: number, skip = '', fill = '') => ids(wallPage(list, n, 5, new Set(skip.split('')), cams(fill)));

  it('pages the fixed list; a featured cam is swapped in place for the next cam not on its page', () => {
    expect([0, 1, 2].map((n) => page(n).join(''))).toEqual(['abcde', 'fghij', 'klabc']);
    expect(page(0, 'c').join('')).toBe('abfde');
    expect(page(1, 'c').join('')).toBe('fghij'); // other pages keep their cams
    expect(page(2, 'c').join('')).toBe('klabd');
    for (let n = 0; n < 3; n++) expect(new Set(page(n, 'ag')).size).toBe(5);
    expect(page(1, 'g')).not.toContain('g');
  });

  it('prefers a ★ road cam outside the list for the swap, and tops up a short list', () => {
    expect(page(0, 'c', 'xy').join('')).toBe('abxde');
    expect(ids(wallPage(cams('ab'), 0, 5, new Set(['a']), cams('xyz')))).toEqual(['x', 'b', 'y', 'z']);
  });

  // Wave-1 review: set=bcc swapped the LCC mouth cam in for the featured Solitude stake.
  it("swaps in the set's own corridor cam before another corridor's", () => {
    const own = new Set(['k']); // the set's ★ road cam, at the end of its list
    expect(ids(wallPage(list, 0, 5, new Set(['c']), cams('xk'), own)).join('')).toBe('abkde');
    const real = wallPage(
      setCams('bcc'),
      0,
      5,
      new Set([setCams('bcc')[0]?.id ?? '']),
      roadFill('bcc'),
      ownRoadIds('bcc'),
    );
    expect(CORRIDORS.bcc.briefingCams).toContain(real[0]?.id);
  });
});

describe('pageOf', () => {
  const list = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
  it('cycles through pageCount pages of 5, the last one filled from the start, none repeating a cam', () => {
    expect(pageCount(list.length, 5)).toBe(2);
    expect(pageOf(list, 0, 5)).toEqual(['a', 'b', 'c', 'd', 'e']);
    expect(pageOf(list, 1, 5)).toEqual(['f', 'g', 'a', 'b', 'c']);
    expect(pageOf(list, 2, 5)).toEqual(pageOf(list, 0, 5));
    expect(pageCount(0, 5)).toBe(1);
  });
  it('returns a list that fits on one page whole', () => {
    expect(pageOf(['a', 'b'], 3, 5)).toEqual(['a', 'b']);
    expect(pageOf([], 1, 5)).toEqual([]);
  });
});

describe('wxSequence', () => {
  const run = (wx: number, steps: number) => Array.from({ length: steps }, (_, n) => wxSequence(n, wx));
  const shown = (seq: ReturnType<typeof run>) => seq.map((s) => (s.weather ? 'W' : s.camPage));

  it('shows a weather page after every wx cam pages, and never with wx 0', () => {
    expect(shown(run(0, 6))).toEqual([0, 1, 2, 3, 4, 5]);
    expect(shown(run(1, 7))).toEqual([0, 'W', 1, 'W', 2, 'W', 3]);
    expect(shown(run(4, 11))).toEqual([0, 1, 2, 3, 'W', 4, 5, 6, 7, 'W', 8]);
  });
  it('never skips or repeats a cam page, and a weather step carries the next one', () => {
    for (const wx of [0, 1, 2, 4, 24]) {
      const cams = run(wx, 200).filter((s) => !s.weather);
      expect(cams.map((s) => s.camPage)).toEqual(cams.map((_, i) => i));
    }
    expect(wxSequence(4, 4)).toEqual({ weather: true, camPage: 4 });
  });
  it('clamps wx to WALL_LIMITS and the step to a whole number from 0', () => {
    expect(shown(run(-3, 3))).toEqual([0, 1, 2]);
    expect(wxSequence(24, 99)).toEqual({ weather: true, camPage: 24 });
    expect(wxSequence(25, 99)).toEqual({ weather: false, camPage: 24 });
    expect(wxSequence(-2, 1)).toEqual({ weather: false, camPage: 0 });
    expect(wxSequence(1.7, 1)).toEqual({ weather: true, camPage: 1 });
    expect(wxSequence(Number.NaN, 4)).toEqual({ weather: false, camPage: 0 });
  });
});

describe('setCams', () => {
  it('starts with the heroes, skips pinned, detail-only and seasonal cams, and ends with the ★ road cams', () => {
    for (const set of WALL_SETS) {
      const cams = setCams(set);
      expect(new Set(ids(cams)).size).toBe(cams.length);
      const pinned = (c: CamDef) => (WALL_PINNED as readonly string[]).includes(c.id);
      expect(cams.some((c) => pinned(c) || c.detailOnly || c.seasonal)).toBe(false);
    }
    const all = ids(setCams('all'));
    expect(all.slice(0, 6)).toEqual(Object.values(HEROES));
    expect(all.slice(-12)).toEqual(Object.values(CORRIDORS).flatMap((c) => c.briefingCams));
  });
  it('limits a canyon set to its resorts and corridor', () => {
    const lcc = setCams('lcc');
    expect(ids(lcc).slice(0, 2)).toEqual([HEROES.alta, HEROES.snowbird]);
    expect(lcc.every((c) => c.resort === 'alta' || c.resort === 'snowbird' || c.corridor === 'lcc')).toBe(true);
    expect(ids(lcc).slice(-3)).toEqual([...CORRIDORS.lcc.briefingCams]);
  });
  // 2026-12-07: page 2 showed the Solitude stake three times (live, -still, featured) and DV Ontario twice.
  it('shows each stake once: no featured-cell cam and no stake beside its -still twin', () => {
    for (const set of WALL_SETS) {
      const cams = setCams(set);
      const has = new Set(ids(cams));
      expect(has.has(WALL_YT_FIRST)).toBe(false);
      const twins = cams.filter((c) => c.isStake && c.fallback?.[0] && has.has(c.fallback[0]));
      expect(twins.filter((c) => CAM_BY_ID.get(c.fallback?.[0] ?? '')?.isStake)).toEqual([]);
    }
    expect(ids(setCams('all'))).toEqual(expect.arrayContaining(['alta-albion-basin', 'solitude-snowstake-still']));
  });
  it('shows stakes only for the stakes set', () => {
    const stakes = setCams('stakes');
    expect(stakes.length).toBeGreaterThan(0);
    expect(stakes.every((c) => c.isStake)).toBe(true);
  });
});

describe('ytOrder', () => {
  it('puts the Solitude stake first and lends every YouTube cam to sets without their own', () => {
    for (const set of WALL_SETS) expect(ytOrder(set)[0]?.id).toBe('solitude-snowstake');
    expect(ytOrder('lcc').length).toBe(ytOrder('all').length);
    expect(
      ytOrder('pc')
        .slice(1)
        .every((c) => c.resort === 'deer-valley'),
    ).toBe(true);
    expect(ytOrder('stakes').every((c) => c.isStake && c.live?.type === 'youtube')).toBe(true);
  });
});

describe('nightStakes', () => {
  it('keeps the pinned row first and swaps the Solitude stake for its Ski Utah still', () => {
    const night = ids(nightStakes());
    expect(night.slice(0, 3)).toEqual([...WALL_PINNED]);
    expect(night).toContain('solitude-snowstake-still');
    expect(night).not.toContain('solitude-snowstake');
  });

  // 2026-12-07: the night wall filled 5 of 9 cells and showed no road cam before 06:30.
  it('nightCams: the stakes, then the ★ road cams one corridor at a time', () => {
    const stakes = ids(nightStakes());
    const all = ids(nightCams('all'));
    expect(all.slice(0, stakes.length)).toEqual(stakes);
    expect(all.slice(stakes.length, stakes.length + 4)).toEqual(
      (['lcc', 'bcc', 'parleys', 'snowbasin'] as const).map((c) => CORRIDORS[c].briefingCams[0]),
    );
    expect(all[6]).toBe('udot-171387');
    expect(all.length).toBeGreaterThanOrEqual(9);
    expect(ids(nightCams('lcc')).slice(stakes.length)).toEqual([...CORRIDORS.lcc.briefingCams]);
    expect(ids(nightCams('stakes'))).toEqual(stakes);
  });
});

// 2026-12-07 review: canyon sets filled 8 of 9 cells at night, the stakes set 5 of 9 by day and night.
describe('roadFill and topUp', () => {
  it('lists every ★ road cam one corridor at a time, the set’s own corridor first', () => {
    const all = ids(roadFill('all'));
    expect(all).toHaveLength(12);
    expect(all.slice(0, 4)).toEqual(ids(nightCams('all')).slice(6, 10));
    expect(ids(roadFill('ogden')).slice(0, 2)).toEqual([
      CORRIDORS.snowbasin.briefingCams[0],
      CORRIDORS.lcc.briefingCams[0],
    ]);
    expect(ids(roadFill('stakes'))).toEqual(all);
  });
  it('tops a short list up to n with no cam twice', () => {
    for (const set of WALL_SETS) {
      const night = ids(topUp(nightCams(set), roadFill(set), 9));
      expect(night).toHaveLength(9);
      expect(new Set(night).size).toBe(9);
    }
  });
});

// Live check 2026-12-08: a frozen Snowbird Little Cloud still with an OFFLINE plate took a cell on the all and lcc sets.
describe('upFirst', () => {
  const cams = (s: string) => s.split('').map((id) => ({ id }) as CamDef);
  const down = (d: CamDef) => d.id === 'b' || d.id === 'y';
  it('leaves down cams out of the rotation and puts them last in the top-up', () => {
    const { rotating, fill } = upFirst(cams('abc'), cams('xyz'), down);
    expect(ids(rotating)).toEqual(['a', 'c']);
    expect(ids(fill)).toEqual(['x', 'z', 'b', 'y']);
    expect(ids(wallPage(rotating, 0, 5, new Set(), fill))).toEqual(['a', 'c', 'x', 'z', 'b']); // only to fill
  });
});

describe('stepSet', () => {
  it('steps through the sets in both directions, wrapping', () => {
    expect(stepSet(WALL_SETS, 'all', 1)).toBe('stakes');
    expect(stepSet(WALL_SETS, 'all', -1)).toBe('ogden');
    expect(stepSet(WALL_SETS, 'ogden', 1)).toBe('all');
  });
});
