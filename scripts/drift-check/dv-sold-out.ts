// Deer Valley's sold-out banner (review parking#01) -> the `dvSoldOut` observation. The Ikon pass page's site alert
// reads "... Ikon Pass reservations are sold out for December 29-31, 2026. ...". The watch always sends what the
// banner says, without spans that have ended ([] once the banner is gone); the site uses it while it is fresh
// (shared/observe.ts soldOutInForce) and config otherwise, so a changed banner needs no edit. The page sits behind
// Imperva: a blocked runner (an error, or a 200 script-only page without the page's own text) is unreachable and
// sends nothing. A banner whose dates do not parse needs code.
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { localDate, monthNum } from '../../src/shared/time.ts';
import { newSite, type SiteResult } from './diff.ts';
import { get, pageFailed } from './http.ts';

const URL = 'https://www.deervalley.com/plan-your-trip/tickets-and-passes/ikon-pass';
const SENTENCE_RE = /sold out for ([^.<]+)/i;
const SPAN_RE = /([A-Z][a-z]+)\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Z][a-z]+)\s+)?(\d{1,2}))?(?:,\s*(\d{4}))?/g;

const pad = (n: number): string => String(n).padStart(2, '0');

/**
 * 'December 29-31, 2026' -> ['2026-12-29..2026-12-31']. A span without a year takes the start year of the next span
 * that has one; 'December 31 - January 2, 2027' starts in 2026. A single day is 'YYYY-MM-DD..YYYY-MM-DD' too.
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
    out.unshift(`${a}..${b}`);
    next = startYear;
  }
  return out;
}

/** The real Ikon pass page names the pass in its text; an Imperva script-only 200 page does not. */
const REAL_PAGE_RE = /Ikon Pass/i;

/** Spans ('a..b' or one day) that have not ended by `today` (a Denver date), each as 'a..b'. */
const current = (spans: readonly string[], today: string): string[] =>
  spans.map((s) => (s.includes('..') ? s : `${s}..${s}`)).filter((s) => (s.split('..').pop() ?? s) >= today);

export async function checkDvSoldOut(now: number = Date.now()): Promise<SiteResult> {
  const r = newSite('Deer Valley sold-out banner', URL);
  const page = await get(URL);
  if (!page.ok) return pageFailed(r, 'the Ikon pass page', page);
  const live = soldOutSpans(page.text);
  const text = page.text.replace(/<script[\s\S]*?<\/script>/gi, '');
  if (live.length === 0 && !REAL_PAGE_RE.test(text)) {
    r.unreachable = `the Ikon pass page: HTTP ${page.status} without the page text (bot wall?)`;
    return r;
  }
  if (live.length === 0 && SENTENCE_RE.test(text)) {
    r.needsCode.push(`the banner's dates did not parse: "${SENTENCE_RE.exec(text)?.[0]}"`);
    return r;
  }
  const today = localDate(now);
  const spans = current(live, today);
  r.observe = { dvSoldOut: spans };
  const config = current(LIFT_RESERVATION['deer-valley'].soldOut, today);
  const shown = (s: readonly string[]) => (s.length ? s.join(', ') : 'none');
  if (spans.join() !== config.join()) {
    r.healed.push(`the site follows the banner (sold out: ${shown(spans)}), not config (${shown(config)})`);
  }
  return r;
}
