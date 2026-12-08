// Roads I/O plan (spec §5.3 "Roads", §5.4, Appendix B). Every call uses follow:false, so each counts exactly one
// subrequest. A failed call is recorded in raw.errors and yields null; only BudgetError/DeadlineError abort the job
// (the dispatcher defers it), and the first WP error is rethrown when no WP feed and no UDOT list answered.
// Keyless: UDOT's /List/GetData has answered 403 to Worker egress, so one MountainPasses call goes first and a 403
// or block skips every other List call (traffic searches included): the rows then come from the WP feeds.
// Keyed (UDOT_API_KEY): the four api/v2 lists every tick (4 of the key's 10 calls a minute). A list that fails
// (HTTP 400 bad key, 401/403, 429, timeout, non-array or empty body, a body lacking a configured roadway or pass)
// falls back to its keyless List pages in the
// same tick, so a bad, revoked or throttled key never darkens a row; raw.fallback says which and why.
import { CORRIDORS, SIGN_SEARCH } from '../../../../config/roads.ts';
import { BlockedError, BudgetError, DeadlineError, type FetchCtx, type FetchOpts, JSON_GET, redact } from '../types.ts';
import type { RoadsRaw } from './raw.ts';
import { KEYED_ENDPOINTS, type KeyedEndpoint, keyedCovers, keyedRows, keyedUrl } from './udot-keyed.ts';
import { fetchPages, listUrl } from './udot-list.ts';

export const SITES: readonly string[] = [...new Set(Object.values(CORRIDORS).map((d) => d.wpSite))];
export const FULL_SIGN_SLOTS: readonly number[] = [0, 4, 8];
export const TRAFFIC_SLOTS: readonly number[] = [2, 6, 10];
export const TRAFFIC_TERMS = ['SR 190', 'SR 210', 'I-80', 'SR 224', 'I-84', 'SR 167', 'SR 226'] as const;
const SNOWBIRD = 'https://api.snowbird.com/api/v1/dor/drupal';
export const BRIGHTON_ROADS = 'https://www.brightonresort.com/api/reportpal-roads?resortName=br';
const WP_FIELDS = 'id,date_gmt,modified_gmt,link,title,content,categories,tags';
export const wpUrl = (site: string): string =>
  `${site}/wp-json/wp/v2/posts?per_page=50&orderby=date&order=desc&_fields=${WP_FIELDS}`; // fetchx bust adds &_=
type Lists = Pick<RoadsRaw, 'conditions' | 'passes' | 'signs'>;
type Get = (url: string, label: string, opts?: FetchOpts) => Promise<unknown>;

/** Keyless stand-in for each keyed list and its calls: unfiltered pages, so a fallback sign pull is complete. */
const FALLBACK: Record<KeyedEndpoint, { calls: number; run: (get: Get) => Promise<unknown[]> }> = {
  roadconditions: { calls: 2, run: (get) => fetchPages(get, 'RoadConditions', '', 2) },
  mountainpasses: { calls: 1, run: async (get) => [await get(listUrl('MountainPasses', 0), 'list:MountainPasses')] },
  messagesigns: { calls: 3, run: (get) => fetchPages(get, 'MessageSigns', '', 3) },
  event: { calls: 2, run: (get) => fetchPages(get, 'traffic', '', 2) },
};
const RESORT_CALLS = 4; // Snowbird roads/parking/alerts + Brighton reportpal-roads
const FALLBACK_CALLS = KEYED_ENDPOINTS.reduce((n, ep) => n + FALLBACK[ep].calls, 0);

export const isKeyed = (ctx: Pick<FetchCtx, 'keyed' | 'secrets'>): boolean => ctx.keyed.udot && !!ctx.secrets.udot;

/**
 * Worst case per tick. Keyless: WP 3 + RoadConditions 2 + MountainPasses 1 + sign searches 3 + Snowbird 3 +
 * Brighton 1 = 13; +3 full MessageSigns pages in slots 0/4/8 = 16; +7 traffic searches in slots 2/6/10 = 20.
 * Keyed: WP 3 + api 4 + Snowbird 3 + Brighton 1 = 11, + every list falling back (2 + 1 + 3 + 2) = 19 in every slot.
 */
export function roadsBudget(ctx: Pick<FetchCtx, 'slot' | 'keyed' | 'secrets'>): number {
  if (isKeyed(ctx)) return SITES.length + KEYED_ENDPOINTS.length + RESORT_CALLS + FALLBACK_CALLS;
  const signs = FULL_SIGN_SLOTS.includes(ctx.slot) ? 3 : 0;
  const traffic = TRAFFIC_SLOTS.includes(ctx.slot) ? TRAFFIC_TERMS.length : 0;
  return 13 + signs + traffic;
}

const fatal = (err: unknown): boolean => err instanceof BudgetError || err instanceof DeadlineError;
const status = (err: unknown): unknown => (err instanceof Error ? (err as { status?: unknown }).status : undefined);
/** The host refuses us (403 or a challenge): retrying other pages this tick only burns subrequests. */
const refused = (err: unknown): boolean => err instanceof BlockedError || status(err) === 403;
/** Why a keyed call failed, for raw.fallback and /api/health: the HTTP status, else the error class. */
function reasonOf(err: unknown): string {
  const s = status(err);
  if (typeof s === 'number') return String(s);
  if (err instanceof BlockedError) return 'blocked';
  return err instanceof Error && /Timeout|Abort/.test(err.name) ? 'timeout' : 'error';
}

export async function fetchRoads(ctx: FetchCtx): Promise<RoadsRaw> {
  const errors: Record<string, string> = {};
  const failures: unknown[] = [];
  let listRefused = false;
  const attempt = async (url: string, label: string, opts: FetchOpts = {}) => {
    try {
      return { data: (await ctx.fetch(url, { ...JSON_GET, ...opts })).data, why: null };
    } catch (err) {
      if (fatal(err)) throw err;
      if (label.startsWith('wp:')) failures.push(err);
      if (label.startsWith('list:') && refused(err)) listRefused = true;
      errors[label] = redact(err instanceof Error ? `${err.name}: ${err.message}` : String(err)).slice(0, 200);
      return { data: null, why: reasonOf(err) };
    }
  };
  const get: Get = async (url, label, opts) => (await attempt(url, label, opts)).data;
  const keyed = isKeyed(ctx);
  const wpTask = Promise.all(
    SITES.map((s) => get(wpUrl(s), `wp:${s.replace(/^https?:\/\//, '')}`, { bust: true, timeoutMs: 10_000 })),
  );
  // Keyed: each api list, else its keyless pages.
  const fallback: Partial<Record<KeyedEndpoint, string>> = {};
  const keyedList = async (ep: KeyedEndpoint, key: string): Promise<{ keyed?: unknown; pages?: unknown[] }> => {
    const { data, why } = await attempt(keyedUrl(ep, key), `api:${ep}`);
    const rows = keyedRows(data);
    if (rows && keyedCovers(ep, rows)) return { keyed: data };
    fallback[ep] = why ?? (rows ? 'partial' : 'empty');
    return { pages: await FALLBACK[ep].run(get) };
  };
  const keyedTask = async (key: string) => {
    const [c, p, s, e] = await Promise.all(KEYED_ENDPOINTS.map((ep) => keyedList(ep, key))); // in that order
    return {
      conditions: c?.pages ?? [c?.keyed],
      passes: p?.pages ?? [p?.keyed],
      signs: s?.pages ?? [s?.keyed],
      traffic: e?.pages ?? null,
      events: e?.keyed,
    };
  };
  // Keyless only: the one List call that decides whether the others are worth making.
  const listProbe = keyed ? Promise.resolve(null) : get(listUrl('MountainPasses', 0), 'list:MountainPasses');
  const keylessTask = (): Promise<Lists> =>
    listProbe.then((p): Lists | Promise<Lists> =>
      listRefused
        ? { conditions: null, passes: null, signs: null }
        : Promise.all([
            fetchPages(get, 'RoadConditions', '', 2),
            Promise.all(SIGN_SEARCH.map((t) => get(listUrl('MessageSigns', 0, t), `list:MessageSigns:${t}`))),
            FULL_SIGN_SLOTS.includes(ctx.slot) ? fetchPages(get, 'MessageSigns', '', 3) : Promise.resolve([]),
          ]).then(([conditions, search, full]) => ({ conditions, passes: [p], signs: [...search, ...full] })),
    );
  const searchTraffic = () => Promise.all(TRAFFIC_TERMS.map((t) => get(listUrl('traffic', 0, t), `list:traffic:${t}`)));
  const udotTask = keyed
    ? keyedTask(ctx.secrets.udot ?? '')
    : Promise.all([
        keylessTask(),
        TRAFFIC_SLOTS.includes(ctx.slot) ? listProbe.then(() => (listRefused ? null : searchTraffic())) : null,
      ]).then(([lists, traffic]) => ({ ...lists, traffic, events: undefined }));
  const resortTask = Promise.all([
    get(`${SNOWBIRD}/roads`, 'snowbird:roads'),
    get(`${SNOWBIRD}/parking`, 'snowbird:parking'),
    get(`${SNOWBIRD}/alerts`, 'snowbird:alerts'),
    get(BRIGHTON_ROADS, 'brighton:roads', { timeoutMs: 10_000 }),
  ]);
  const [wpBodies, { events, ...udot }, [sbRoads, sbParking, sbAlerts, brighton]] = await Promise.all([
    wpTask,
    udotTask,
    resortTask,
  ]);
  if (failures.length === SITES.length && (udot.conditions ?? []).every((p) => p === null)) throw failures[0];
  return {
    keyed,
    wp: Object.fromEntries(SITES.map((s, i) => [s, wpBodies[i] ?? null])),
    ...udot,
    ...(events === undefined ? {} : { events }),
    ...(Object.keys(fallback).length ? { fallback } : {}),
    snowbird: { roads: sbRoads, parking: sbParking, alerts: sbAlerts },
    brighton,
    errors,
  };
}
