// Deer Valley sold-out banner vs config/ikon.ts LIFT_RESERVATION['deer-valley'].soldOut (review parking#01). The
// Ikon pass page's site alert reads "... Ikon Pass reservations are sold out for December 29-31, 2026. ...". The
// spans the banner names must equal the config spans: a new sold-out date, or a banner gone while the config still
// lists dates, is drift. The page sits behind Imperva, so a blocked runner only reports it unreachable.
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { monthNum } from '../../src/shared/time.ts';
import { newSite, type SiteResult } from './diff.ts';
import { get, pageFailed } from './http.ts';

const URL = 'https://www.deervalley.com/plan-your-trip/tickets-and-passes/ikon-pass';
const SENTENCE_RE = /sold out for ([^.<]+)/i;
const SPAN_RE = /([A-Z][a-z]+)\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Z][a-z]+)\s+)?(\d{1,2}))?(?:,\s*(\d{4}))?/g;

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * 'December 29-31, 2026' -> ['2026-12-29..2026-12-31']. A span without a year takes the start year of the next span
 * that has one; 'December 31 - January 2, 2027' starts in 2026.
 */
export function soldOutSpans(html: string): string[] {
  const sentence = SENTENCE_RE.exec(html)?.[1] ?? '';
  const raw = [...sentence.matchAll(SPAN_RE)].filter((m) => monthNum(m[1] ?? '') > 0);
  const out: string[] = [];
  let next: number | null = null; // start year of the span after this one
  for (const m of raw.reverse()) {
    const year: number | null = m[5] ? Number(m[5]) : next;
    if (year === null) continue;
    const mo = monthNum(m[1] ?? '');
    const endMo = m[3] ? monthNum(m[3]) : mo;
    const startYear: number = endMo < mo ? year - 1 : year;
    const a = `${startYear}-${pad(mo)}-${pad(Number(m[2]))}`;
    const b = m[4] ? `${year}-${pad(endMo)}-${pad(Number(m[4]))}` : a;
    out.unshift(a === b ? a : `${a}..${b}`);
    next = startYear;
  }
  return out;
}

export async function checkDvSoldOut(): Promise<SiteResult> {
  const r = newSite('Deer Valley Ikon sold-out banner', URL);
  const page = await get(URL);
  if (!page.ok) return pageFailed(r, 'the Ikon pass page', page);
  const live = soldOutSpans(page.text);
  if (live.length === 0) r.notes.push('no "sold out for <dates>" banner on the page');
  r.checks.push({ what: 'sold-out date spans', expected: LIFT_RESERVATION['deer-valley'].soldOut, live });
  return r;
}
