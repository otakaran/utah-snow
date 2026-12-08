// Pure wall paging (spec §8.4): which cams cells 1–5 page through for a `set` (heroes first, then the set's other
// cams, then its ★ road cams), one page of them, where the full-screen weather page falls in the rotation, the
// featured YouTube cell's order (Solitude stake first) and the night list (stakes, then ★ road cams). The caller
// keeps only the tiles the cams feature shows right now (visibleCams).
import { CAM_BY_ID, CAMS, HEROES, RESORT_CAMS, STAKE_ORDER } from '../../../../config/cams/index.ts';
import { CORRIDORS } from '../../../../config/roads.ts';
import {
  WALL_LIMITS,
  WALL_NIGHT_STILL,
  WALL_PINNED,
  WALL_SET_DEFS,
  WALL_YT_FIRST,
  type WallSet,
} from '../../../../config/wall.ts';
import type { CamDef, Corridor } from '../../../shared/types.ts';

const PINNED: ReadonlySet<string> = new Set(WALL_PINNED);

const defs = (ids: readonly string[]): CamDef[] => ids.flatMap((id) => CAM_BY_ID.get(id) ?? []);
const uniq = (list: readonly CamDef[]): CamDef[] => [...new Map(list.map((c): [string, CamDef] => [c.id, c])).values()];

/**
 * A stake shows once: drop a stake that is the first fallback of another stake in the list (DV's -still twin; the
 * live slot's tile already falls back to that picture). Hero fallbacks (Baldy's Albion, High Rustler) stay.
 */
function oneStakeEach(list: readonly CamDef[]): CamDef[] {
  const twins = new Set(list.filter((c) => c.isStake).flatMap((c) => c.fallback?.[0] ?? []));
  return list.filter((c) => !(c.isStake && twins.has(c.id)));
}

/**
 * Cells 1–5 of `set`, in order: heroes, the set's other cams (stakes first), then its ★ road cams. Pinned,
 * detail-only and seasonal (live-only) cams are left out, and so is the featured cell's first cam (WALL_YT_FIRST)
 * and any stake twin (oneStakeEach), so no stake shows twice on a page.
 */
export function setCams(set: WallSet): CamDef[] {
  const def = WALL_SET_DEFS[set];
  const own = def.resorts.flatMap((r): readonly CamDef[] => RESORT_CAMS[r]);
  const usable = (c: CamDef) => !PINNED.has(c.id) && !c.detailOnly && !c.seasonal && c.id !== WALL_YT_FIRST;
  if (def.stakesOnly) return oneStakeEach(own.filter((c) => c.isStake && usable(c)));
  const heroes = defs(def.resorts.map((r) => HEROES[r]));
  const rest = own.filter((c) => !c.hero && usable(c)).sort((a, b) => Number(b.isStake) - Number(a.isStake));
  const roads = defs(def.corridors.flatMap((c) => CORRIDORS[c].briefingCams));
  return uniq(oneStakeEach([...heroes, ...rest, ...roads]));
}

/**
 * Night cells: the night stakes, then the set's ★ road cams one corridor at a time (lcc[0], bcc[0], parleys[0],
 * snowbasin[0], lcc[1] …), so a short grid still shows every canyon. The caller keeps the visible ones and the
 * first 9 (WallGrid).
 */
export function nightCams(set: WallSet): CamDef[] {
  return uniq([...nightStakes(), ...interleave(WALL_SET_DEFS[set].corridors)]);
}

/** Ids of the set's own corridors' ★ road cams (what wallPage swaps in first). */
export const ownRoadIds = (set: WallSet): ReadonlySet<string> =>
  new Set(WALL_SET_DEFS[set].corridors.flatMap((c) => CORRIDORS[c].briefingCams));

/** The ★ road cams of `corridors`, one corridor at a time: c1[0], c2[0] …, c1[1], c2[1] … */
function interleave(corridors: readonly Corridor[]): CamDef[] {
  const lists = corridors.map((c) => defs(CORRIDORS[c].briefingCams));
  const longest = Math.max(0, ...lists.map((l) => l.length));
  return Array.from({ length: longest }, (_, i) => lists.flatMap((l) => l[i] ?? [])).flat();
}

const ALL_CORRIDORS = Object.keys(CORRIDORS) as Corridor[];

/**
 * What tops up a short wall page (a set with few cams, the stakes set, a canyon set at night): every ★ road cam,
 * one corridor at a time, the set's own corridors first.
 */
export function roadFill(set: WallSet): CamDef[] {
  const own = WALL_SET_DEFS[set].corridors;
  return interleave([...own, ...ALL_CORRIDORS.filter((c) => !own.includes(c))]);
}

/**
 * The wall's rotating list and its top-up without cams that are down (Offline plate, e.g. a frozen Snowbird Little
 * Cloud still): a down cam only fills a cell nothing else can, at the very end of the top-up.
 */
export function upFirst(
  rotating: readonly CamDef[],
  fill: readonly CamDef[],
  down: (d: CamDef) => boolean,
): { rotating: CamDef[]; fill: CamDef[] } {
  const up = (l: readonly CamDef[]) => l.filter((d) => !down(d));
  return { rotating: up(rotating), fill: uniq([...up(fill), ...rotating.filter(down), ...fill.filter(down)]) };
}

/** `list` topped up from `fill` to `n` cams, none twice. */
export function topUp(list: readonly CamDef[], fill: readonly CamDef[], n: number): CamDef[] {
  return uniq([...list, ...fill]).slice(0, Math.max(n, 0));
}

/**
 * Cells 1–5 on cam page `page`: that page of the fixed `list` (pageOf, so page boundaries never move), each cam in
 * `skip` (what the featured cell shows this turn) swapped in place for the next cam that is not on the page (the
 * set's `own` ★ road cams first, so a BCC wall swaps in a BCC cam rather than the LCC mouth; then ★ road cams
 * outside the list, then the list after the page), and a short page topped up the same way.
 */
export function wallPage(
  list: readonly CamDef[],
  page: number,
  size: number,
  skip: ReadonlySet<string>,
  fill: readonly CamDef[],
  own: ReadonlySet<string> = new Set(),
): CamDef[] {
  const base = pageOf(list, page, size);
  const onPage = new Set(base.map((d) => d.id));
  const inList = new Set(list.map((d) => d.id));
  const start = list.length <= size ? 0 : (Math.max(0, Math.floor(page)) % pageCount(list.length, size)) * size;
  const after = [...list.slice(start + size), ...list.slice(0, start)];
  const mine = [...after, ...fill].filter((d) => own.has(d.id));
  const spare = uniq([...mine, ...fill.filter((d) => !inList.has(d.id)), ...after]).filter(
    (d) => !onPage.has(d.id) && !skip.has(d.id),
  );
  const out = base.flatMap((d) => (skip.has(d.id) ? (spare.shift() ?? []) : d));
  while (out.length < size && spare.length > 0) out.push(spare.shift() as CamDef);
  return out;
}

/** Cells 1–5: the rotating stills. */
export const ROTATING = 5;

/** How many pages of `size` cells `count` cams fill (at least 1): the wall footer's "page 2/3". */
export const pageCount = (count: number, size: number): number => Math.max(1, Math.ceil(count / size));

/**
 * Page `page` (0, 1, 2 ...) of `list` in `size` cells, cycling through pageCount pages; the last page fills up
 * from the start, so no cam shows twice on one page. A list that fits in one page is returned whole.
 */
export function pageOf<T>(list: readonly T[], page: number, size: number): T[] {
  if (list.length <= size) return [...list];
  const start = (Math.max(0, Math.floor(page)) % pageCount(list.length, size)) * size;
  return Array.from({ length: size }, (_, i) => list[(start + i) % list.length] as T);
}

/**
 * Rotation step `n` (one `rotate` period each) with a weather page after every `wx` cam pages: step n is the weather
 * page when `wx > 0` and n % (wx + 1) === wx, and otherwise shows cam page n − floor(n / (wx + 1)), so cam pages
 * never skip or repeat. A weather step carries the cam page that follows it (the hidden grid already holds it).
 * `wx` clamps to WALL_LIMITS.wx; 0 never shows the weather page.
 */
export function wxSequence(n: number, wx: number): { weather: boolean; camPage: number } {
  const step = Math.max(0, Math.floor(n) || 0);
  const [lo, hi] = WALL_LIMITS.wx;
  const every = Math.min(hi, Math.max(lo, Math.floor(wx) || 0));
  if (every === 0) return { weather: false, camPage: step };
  return { weather: step % (every + 1) === every, camPage: step - Math.floor(step / (every + 1)) };
}

const isYt = (c: CamDef): boolean => c.live?.type === 'youtube';

/**
 * Cams the featured YouTube cell rotates through: the Solitude stake first, then the set's YouTube cams (stakes
 * only for `stakes`); a set without YouTube cams of its own (lcc, ogden) borrows every other one.
 */
export function ytOrder(set: WallSet): CamDef[] {
  const def = WALL_SET_DEFS[set];
  const first = defs([WALL_YT_FIRST]);
  const all = CAMS.filter((c) => isYt(c) && (!def.stakesOnly || c.isStake));
  const own = all.filter((c) => c.resort !== null && def.resorts.includes(c.resort));
  const rest = own.some((c) => c.id !== WALL_YT_FIRST) ? own : all;
  return uniq([...first, ...rest]);
}

/** Night tiles: the pinned row, then the other STAKE_ORDER stakes, each swapped for its night still if it has one. */
export function nightStakes(): CamDef[] {
  return uniq(defs([...WALL_PINNED, ...STAKE_ORDER].map((id) => WALL_NIGHT_STILL[id] ?? id)));
}

/** The next set for ←/→ in WALL_SETS order, wrapping. */
export function stepSet(sets: readonly WallSet[], current: WallSet, dir: 1 | -1): WallSet {
  const i = sets.indexOf(current);
  const next = (Math.max(0, i) + dir + sets.length) % sets.length;
  return sets[next] ?? current;
}
