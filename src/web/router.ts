// Hash routes (spec §8.1). `route` is a signal; app.tsx `Outlet` maps each route to its view.
// Unknown paths and unknown resort ids redirect to '#/'. This module stays pure (no feature imports), so features
// may import `route` and the href helpers without an import cycle.
// Views are wired in app.tsx `Outlet` (briefing, resort, weather, cams, tracker, settings, wall).
import { signal } from '@preact/signals';
import { RESORT_IDS, RESORTS } from '../../config/resorts.ts';
import { WALL_LIMITS, WALL_SETS, type WallSet } from '../../config/wall.ts';
import type { ResortId } from '../shared/types.ts';

export { WALL_SETS, type WallSet };

export interface WallParams {
  rotate: number; // seconds per page
  yt: number; // seconds a YouTube player may run
  set: WallSet;
  hls: number; // max concurrent HLS players (0 = stills only)
  wx: number; // cam pages between full-screen weather pages (0 = never)
  force?: true; // '?force=1': the wall under WALL_MIN_WIDTH too (the launcher's "Open anyway"), zoomed to fit
}

export type Route =
  | { name: 'briefing' }
  | { name: 'resort'; id: ResortId }
  | { name: 'cams' }
  | { name: 'weather'; resort: ResortId | null }
  | { name: 'wall'; params: WallParams }
  | { name: 'tracker'; add?: true } // '#/tracker?add': People focuses its name input ("Not listed? Add me…")
  | { name: 'settings' };

export type RouteName = Route['name'];

export const WALL_DEFAULTS: WallParams = { rotate: 20, yt: 180, set: 'all', hls: 2, wx: 4 };
const BRIEFING: Route = { name: 'briefing' };
const SIMPLE = ['cams', 'settings'] as const;

export const isResortId = (id: string): id is ResortId => (RESORT_IDS as readonly string[]).includes(id);

/** An integer from a URL param or a stored value, clamped to [lo, hi]; otherwise the fallback. */
function intIn(raw: unknown, [lo, hi]: readonly [number, number], fallback: number): number {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : Number.NaN;
  return Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
}

/**
 * Wall options from any key lookup (URL params or the stored object): numbers clamp to WALL_LIMITS, and invalid
 * fields fall back to `defaults`. `force` is never stored: only the URL sets it (parseHash).
 */
export function wallParams(
  get: (key: Exclude<keyof WallParams, 'force'>) => unknown,
  defaults: WallParams = WALL_DEFAULTS,
): WallParams {
  const set = get('set');
  return {
    rotate: intIn(get('rotate'), WALL_LIMITS.rotate, defaults.rotate),
    yt: intIn(get('yt'), WALL_LIMITS.yt, defaults.yt),
    set: typeof set === 'string' && (WALL_SETS as readonly string[]).includes(set) ? (set as WallSet) : defaults.set,
    hls: intIn(get('hls'), WALL_LIMITS.hls, defaults.hls),
    wx: intIn(get('wx'), WALL_LIMITS.wx, defaults.wx),
  };
}

/**
 * Parses a location hash ('#/resort/alta', '#/wall?rotate=30'). Null means "redirect to #/".
 * `wallDefaults` fills the wall params the URL leaves out (the stored settings; URL params win).
 */
export function parseHash(hash: string, wallDefaults: WallParams = WALL_DEFAULTS): Route | null {
  const raw = hash.replace(/^#/, '');
  const qi = raw.indexOf('?');
  const path = (qi === -1 ? raw : raw.slice(0, qi)).replace(/\/+$/, '');
  const query = qi === -1 ? '' : raw.slice(qi + 1);
  const parts = path.split('/').filter(Boolean);
  const [head, arg] = parts;
  if (head === undefined) return BRIEFING;
  if (head === 'resort' && parts.length === 2 && arg !== undefined) {
    let id = '';
    try {
      id = decodeURIComponent(arg);
    } catch {
      return null;
    }
    return isResortId(id) ? { name: 'resort', id } : null;
  }
  if (parts.length !== 1) return null;
  if (head === 'wall') {
    const q = new URLSearchParams(query);
    const params = wallParams((k) => q.get(k), wallDefaults);
    return { name: 'wall', params: q.get('force') === '1' ? { ...params, force: true } : params };
  }
  if (head === 'tracker')
    return new URLSearchParams(query).has('add') ? { name: 'tracker', add: true } : { name: head };
  if (head === 'weather') {
    const r = new URLSearchParams(query).get('r');
    return { name: 'weather', resort: r !== null && isResortId(r) ? r : null }; // an unknown ?r= falls back, no redirect
  }
  const simple = SIMPLE.find((s) => s === head);
  return simple ? { name: simple } : null;
}

export const resortHref = (id: ResortId): string => `#/resort/${id}`;

/** '#/weather' (the crew pick's resort) or '#/weather?r=snowbird'. */
export const weatherHref = (id?: ResortId | null): string => (id ? `#/weather?r=${id}` : '#/weather');

/** '#/wall?rotate=20&yt=180&set=all&hls=2&wx=4' (+ '&force=1'): the settings page's "Open wall" link. */
export function wallHref(p: WallParams): string {
  return `#/wall?rotate=${p.rotate}&yt=${p.yt}&set=${p.set}&hls=${p.hls}&wx=${p.wx}${p.force ? '&force=1' : ''}`;
}

const PAGE_NAMES: Record<Exclude<RouteName, 'briefing' | 'resort'>, string> = {
  weather: 'Weather',
  cams: 'Cams',
  tracker: 'Tracker',
  settings: 'Settings',
  wall: 'Wall',
};

/** document.title of a route: 'Utah Snow' for the briefing, else 'Alta · Utah Snow', 'Cams · Utah Snow' … */
export function pageTitle(r: Route): string {
  if (r.name === 'briefing') return 'Utah Snow';
  return `${r.name === 'resort' ? RESORTS[r.id].name : PAGE_NAMES[r.name]} · Utah Snow`;
}

/** "Not listed? Add me…" in the I-am selects: the tracker's Crew section with its name input focused. */
export const ADD_ME_HREF = '#/tracker?add';

export const route = signal<Route>(BRIEFING);

// Back/Forward scroll memory. Hash routes re-render one document: the browser's own restore landed before the new
// page rendered and the route's scrollTo(0, 0) then overwrote it. So restoration is manual: each history entry gets an
// id in history.state, the y of the entry being left is kept per id (also in sessionStorage, so a build-guard reload
// keeps its place), and an entry seen before gets its y back once the page has grown tall enough. A new entry starts
// at the top.
// When to read the y being left (measured 2026-12-07, Playwright Chromium and WebKit; .cache/rv/order.mjs):
// - Every hash navigation fires popstate, then hashchange. At popstate scrollY is still the page being left in both
//   engines: setting location.hash, Back and Forward alike.
// - At hashchange Chromium still has it too, but WebKit has already applied the target entry's y on Forward
//   (scrollRestoration 'manual' notwithstanding). Reading scrollY there saved the wrong page's y (WebKit
//   Back -> Forward -> Back landed the briefing at the resort's 900, and a reload kept it).
// - The scroll event trails a programmatic scrollTo by a frame, so the last scroll event's y can be stale when a
//   navigation follows in the same frame (the flake cd8fd45 fixed); it is only the fallback for a hashchange that
//   came without a popstate.
const SCROLL_KEY = 'utahsnow.scroll';
const KEEP_ENTRIES = 50;
const RESTORE_FRAMES = 60; // about 1 s for late content (cards, cams) to make the page tall enough
const savedY = new Map<string, number>(readScroll());
let entryId = '';
let restoreToken = 0;
let leaveY: number | null = null; // scrollY at the latest popstate: the page being left
let eventY = 0; // the last scroll event's y (fallback only)

function readScroll(): [string, number][] {
  try {
    const raw: unknown = JSON.parse(sessionStorage.getItem(SCROLL_KEY) ?? '[]');
    return Array.isArray(raw) ? (raw as [string, number][]).slice(-KEEP_ENTRIES) : [];
  } catch {
    return [];
  }
}

/** Remembers `y` for the current entry (memory and sessionStorage). */
function saveScroll(y: number): void {
  if (!entryId) return;
  savedY.delete(entryId); // re-insert: the newest entries survive the KEEP_ENTRIES trim
  savedY.set(entryId, Math.round(y));
  try {
    sessionStorage.setItem(SCROLL_KEY, JSON.stringify([...savedY].slice(-KEEP_ENTRIES)));
  } catch {
    // Private mode or quota: Back still restores within this page load.
  }
}

/** Reads this history entry's id from history.state, writing a new one if it has none; true when it had one. */
function enterEntry(): boolean {
  const state: unknown = history.state;
  const obj = state !== null && typeof state === 'object' ? (state as Record<string, unknown>) : {};
  if (typeof obj.sr === 'string') {
    entryId = obj.sr;
    return true;
  }
  entryId = Math.random().toString(36).slice(2, 10);
  history.replaceState({ ...obj, sr: entryId }, '');
  return false;
}

/** Scrolls back to `y`, retrying each frame until the page is tall enough (RESTORE_FRAMES at most). */
function restoreTo(y: number): void {
  const token = ++restoreToken;
  let frames = 0;
  const step = () => {
    if (token !== restoreToken) return; // a newer navigation or the reader's own scroll took over
    scrollTo(0, y);
    if (Math.abs(scrollY - y) > 1 && ++frames < RESTORE_FRAMES) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

const samePage = (a: Route, b: Route): boolean =>
  a.name === b.name && (a.name !== 'resort' || b.name !== 'resort' || a.id === b.id);

/** Subscribes to hashchange and syncs `route` (and the scroll position per history entry); call once from main.tsx. */
export function startRouter(wallDefaults: () => WallParams = () => WALL_DEFAULTS): void {
  if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
  const sync = (first: boolean) => {
    const next = parseHash(location.hash, wallDefaults());
    if (!next) {
      location.replace('#/'); // fires hashchange, which lands on the briefing
      return;
    }
    if (!first) saveScroll(leaveY ?? eventY); // the entry being left (see the event order above)
    leaveY = null;
    const seen = enterEntry();
    const prev = route.peek();
    route.value = next;
    const y = seen ? savedY.get(entryId) : undefined;
    if (!first && samePage(prev, next)) {
      // '#/tracker?add' -> '#/tracker', a wall set change, another resort's weather: a new entry stays put; Back and
      // Forward between two entries of one page (#/weather?r=alta <-> ?r=snowbird) still restore their places.
      if (y !== undefined) restoreTo(y);
      return;
    }
    if (y !== undefined && y > 0) restoreTo(y);
    else if (!first) {
      restoreToken++;
      scrollTo(0, 0); // a new page starts at its top; hash routes do not scroll by themselves
    }
  };
  const stopRestore = () => restoreToken++;
  addEventListener('wheel', stopRestore, { passive: true });
  addEventListener('touchstart', stopRestore, { passive: true });
  addEventListener('scroll', () => (eventY = scrollY), { passive: true });
  addEventListener('popstate', () => (leaveY = scrollY));
  addEventListener('pagehide', () => saveScroll(scrollY)); // a reload (build guard) keeps this entry's place
  addEventListener('hashchange', () => sync(false));
  sync(true);
}
