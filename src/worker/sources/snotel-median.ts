// SNOTEL snowpack medians (C.3 stations flagged `median: true`): one DAILY WTEQ request with the 1991-2020 median
// per day (AWDB centralTendencyType=MEDIAN). Runs inside the maintenance job at 08Z (yesterday's daily value is in by
// then). Job 'snotel-median', row `snotel:median` = {[triplet]: {date, sweIn, medianIn}}. The hourly snotel job reads
// the row and stores pctMedian = its live SWE over the median beside sweIn. One subrequest.
import { SNOTEL } from '../../../config/resorts.ts';
import { MAINT } from '../../../config/schedule.ts';
import { num, range } from '../../shared/num.ts';
import { HOUR } from '../../shared/time.ts';
import { type FetchCtx, type Output, type Source, ValidationError } from './types.ts';

export const MEDIAN_ROW = 'snotel:median';
const TRIPLETS = (Object.keys(SNOTEL) as (keyof typeof SNOTEL)[]).filter((t) => SNOTEL[t].median);
const BASE = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1/data';
export const SNOTEL_MEDIAN_URL = `${BASE}?stationTriplets=${TRIPLETS.join(',')}&elements=WTEQ&duration=DAILY&beginDate=-3&endDate=0&centralTendencyType=MEDIAN`;

export interface SweMedian {
  date: string; // the daily value's date, 'YYYY-MM-DD'
  sweIn: number;
  medianIn: number;
}

/** True in the maintenance tick that runs this job: MAINT.utcHours[0] (08Z, with the D1 prune). */
export const snotelMedianDue = (now: number): boolean => Math.floor(now / HOUR) % 24 === MAINT.utcHours[0];

type Values = { date?: unknown; value?: unknown; median?: unknown }[];

/** Pure: AWDB body -> {triplet: the newest day with both a value and a median}. Gate: at least one station. */
export function parseSnotelMedian(raw: unknown): Record<string, SweMedian> {
  let doc = raw;
  if (typeof raw === 'string') {
    try {
      doc = JSON.parse(raw);
    } catch {
      throw new ValidationError('snotel-median: body is not JSON');
    }
  }
  if (!Array.isArray(doc)) throw new ValidationError('snotel-median: body is not an array');
  const out: Record<string, SweMedian> = {};
  for (const st of doc as { stationTriplet?: unknown; data?: { values?: unknown }[] }[]) {
    const triplet = typeof st?.stationTriplet === 'string' ? st.stationTriplet : '';
    if (!TRIPLETS.includes(triplet as (typeof TRIPLETS)[number])) continue;
    const values = (Array.isArray(st.data?.[0]?.values) ? st.data[0].values : []) as Values;
    for (const v of [...values].reverse()) {
      const sweIn = range(num(v?.value), 0, 200);
      const medianIn = range(num(v?.median), 0, 200);
      if (typeof v?.date === 'string' && sweIn !== null && medianIn !== null) {
        out[triplet] = { date: v.date.slice(0, 10), sweIn, medianIn };
        break;
      }
    }
  }
  if (Object.keys(out).length === 0) throw new ValidationError('snotel-median: no station has a value and a median');
  return out;
}

export const snotelMedian: Source<string> = {
  id: 'snotel-median',
  staleAfterMin: 2880,
  rows: [MEDIAN_ROW],
  maxSubrequests: () => 1, // redirects are not followed
  probes: [], // the AWDB host is the snotel adapter's probe
  async fetch(ctx: FetchCtx): Promise<string> {
    const res = await ctx.fetch<string>(SNOTEL_MEDIAN_URL, { headers: { Accept: 'application/json' }, follow: false });
    if (res.status !== 200) throw new Error(`snotel-median: HTTP ${res.status} (redirects are not followed)`);
    return res.data;
  },
  parse: (raw: string): Output => ({ rows: { [MEDIAN_ROW]: parseSnotelMedian(raw) } }),
};
