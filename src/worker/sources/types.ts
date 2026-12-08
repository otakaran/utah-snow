// The source adapter contract (spec §3.2, §5.2). Adapters import only this file, src/shared/, config/ and their
// own helper folder; `import type` from src/worker/lib is allowed, value imports are not: the fetchx error classes
// the dispatcher matches with instanceof reach adapters through the re-export below (check-repo allows only that).
import type { FetchOpts, FetchX } from '../lib/fetchx.ts';

export type { FetchOpts, FetchResult, FetchX } from '../lib/fetchx.ts';
export { BlockedError, BudgetError, DeadlineError, redact } from '../lib/fetchx.ts';

/** Last-good payloads by source_state id. */
export type PrevRows = Record<string, unknown>;

export interface Source<Raw = unknown> {
  id: string; // job id used in config/schedule.ts, e.g. 'resort:alta', 'roads', 'nws-grid:alta:summit'
  staleAfterMin: number; // default for the rows it writes (§5.4)
  rows: string[]; // source_state ids this job writes (usually [id])
  reads?: readonly string[]; // other jobs' rows whose last-good payloads the dispatcher also loads into ctx.prev
  staleByRow?: Readonly<Record<string, number>>; // per-row staleAfterMin overrides (rows not listed use the default)
  rowsDue?(now: number): readonly string[]; // rows a run at `now` writes when only some are due (maintenance)
  maxSubrequests(ctx: FetchCtx): number; // worst case incl. redirects; the dispatcher admits jobs against BUDGET (45)
  maxPuts?: number; // KV puts per run (stake frames); with its one D1 batch they count against SUBREQUEST_LIMIT (50)
  probes: { hostId: string; url: string }[]; // what /api/debug/probe GETs for this source (the allowlist is the union)
  fetch(ctx: FetchCtx): Promise<Raw>; // all I/O via ctx.fetch (fetchx); never D1/KV
  parse(raw: Raw, ctx: ParseCtx): Output; // pure; throws ValidationError → rows keep last-good payload
}
export interface FetchCtx {
  fetch: FetchX;
  now: number;
  slot: number;
  morning: boolean;
  keyed: { yt: boolean; udot: boolean };
  secrets: { yt?: string; udot?: string };
  prev: PrevRows;
}
export interface ParseCtx {
  now: number;
  prev: PrevRows;
}
export interface Output {
  rows: Record<string /* source_id */, unknown>;
  frames?: Frame[];
}
/** A binary stake frame for KV (§6.3); `camId` and `meta` feed the stake_frames index row and the KV metadata. */
export interface Frame {
  key: string; // cam:{camId}:{t}
  t: number;
  bytes: ArrayBuffer;
  camId?: string;
  meta?: { lm: string; etag: string | null; bytes: number };
}

/** Thrown by parse() when a validation gate fails (§5.2 table): the job counts as an error, payloads are kept. */
export class ValidationError extends Error {
  override name = 'ValidationError';
}

// Shared request helpers. follow:false keeps each job's worst case exact (every redirect hop is a subrequest).
/** A JSON body without redirects; a 3xx body then fails JSON.parse and the job errors. */
export const JSON_GET: FetchOpts = { headers: { Accept: 'application/json' }, body: 'json', follow: false };
/** api.weather.gov GeoJSON as text (getJson parses it); fetchx adds the UA, without which NWS answers 403. */
export const GEOJSON_GET: FetchOpts = { headers: { Accept: 'application/geo+json' }, follow: false };

/** GET that must answer 200 with a JSON body (a 3xx is not followed and fails); `label` prefixes the errors. */
export async function getJson(
  ctx: Pick<FetchCtx, 'fetch'>,
  url: string,
  label: string,
  opts: FetchOpts = GEOJSON_GET,
): Promise<unknown> {
  const res = await ctx.fetch<string>(url, { ...opts, body: 'text' });
  if (res.status !== 200) throw new Error(`${label}: HTTP ${res.status} (redirects are not followed)`);
  try {
    return JSON.parse(res.data);
  } catch {
    throw new ValidationError(`${label}: body is not JSON`);
  }
}
