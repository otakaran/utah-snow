// Deer Valley's sold-out banner (review parking#01) -> the `dvSoldOut` observation. The Ikon pass page's site alert
// reads "... Ikon Pass reservations are sold out for December 29-31, 2026. ...". The dates are read from the page's
// visible text (tags stripped, so "sold out for <strong>December 29-31</strong>" reads too; "for", "on", "from",
// "between" all lead in). The watch sends the banner's spans without those that have ended; the site uses them while
// fresh (shared/observe.ts soldOutInForce) and config otherwise. An empty list goes out only when the visible text
// has no "sold out" at all. "sold out" with no span that parses, or a span skipped for lack of a year, needs code and
// sends nothing, so config stays in force. The page sits behind Imperva: a blocked runner (an error, or a 200
// script-only page without the page's own text) is unreachable and sends nothing.
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { localDate, monthNum } from '../../src/shared/time.ts';
import { newSite, type SiteResult } from './diff.ts';
import { get, pageFailed } from './http.ts';

const URL = 'https://www.deervalley.com/plan-your-trip/tickets-and-passes/ikon-pass';
const SOLD_RE = /sold out/i;
const SENTENCE_RE = /sold out (?:for|on|from|between|through)?\s*([^.]+)/i;
const SPAN_RE = /([A-Z][a-z]+)\s+(\d{1,2})(?:\s*[-–]\s*(?:([A-Z][a-z]+)\s+)?(\d{1,2}))?(?:,\s*(\d{4}))?/g;

const pad = (n: number): string => String(n).padStart(2, '0');

/** The page's visible text: scripts and styles dropped, tags as spaces, common entities decoded. */
export function visibleText(html: string): string {
  return html
    .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&ndash;|&#8211;/g, '–')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 'December 29-31, 2026' -> ['2026-12-29..2026-12-31'] in `spans`. A span without a year takes the start year of the
 * next span that has one ('December 31 - January 2, 2027' starts in 2026); one with no later year is counted in
 * `skipped`. A single day is 'YYYY-MM-DD..YYYY-MM-DD' too. `text` is visible text (visibleText).
 */
export function soldOutSpans(text: string): { spans: string[]; skipped: number } {
  const sentence = SENTENCE_RE.exec(text)?.[1] ?? '';
  const raw = [...sentence.matchAll(SPAN_RE)].filter((m) => monthNum(m[1] ?? '') > 0);
  const spans: string[] = [];
  let skipped = 0;
  let next: number | null = null; // start year of the span after this one
  for (const m of raw.reverse()) {
    const year: number | null = m[5] ? Number(m[5]) : next;
    if (year === null) {
      skipped++;
      continue;
    }
    const mo = monthNum(m[1] ?? '');
    const endMo = m[3] ? monthNum(m[3]) : mo;
    const startYear: number = endMo < mo ? year - 1 : year;
    const a = `${startYear}-${pad(mo)}-${pad(Number(m[2]))}`;
    const b = m[4] ? `${year}-${pad(endMo)}-${pad(Number(m[4]))}` : a;
    spans.unshift(`${a}..${b}`);
    next = startYear;
  }
  return { spans, skipped };
}

/** The real Ikon pass page names the pass in its text; an Imperva script-only 200 page does not. */
const REAL_PAGE_RE = /Ikon Pass/i;

/** Spans 'a..b' that have not ended by `today` (a Denver date); config may also list single days. */
const current = (spans: readonly string[], today: string): string[] =>
  spans.map((s) => (s.includes('..') ? s : `${s}..${s}`)).filter((s) => (s.split('..').pop() ?? s) >= today);

export async function checkDvSoldOut(now: number = Date.now()): Promise<SiteResult> {
  const r = newSite('Deer Valley sold-out banner', URL);
  const page = await get(URL);
  if (!page.ok) return pageFailed(r, 'the Ikon pass page', page);
  const text = visibleText(page.text);
  if (!REAL_PAGE_RE.test(text)) {
    r.unreachable = `the Ikon pass page: HTTP ${page.status} without the page text (bot wall?)`;
    return r;
  }
  const { spans: live, skipped } = soldOutSpans(text);
  const sold = SOLD_RE.test(text);
  if (sold && (live.length === 0 || skipped > 0)) {
    const at = text.search(SOLD_RE);
    const why = skipped > 0 ? `${skipped} span(s) without a year` : 'no dates parsed';
    r.needsCode.push(`the banner did not parse (${why}): "${text.slice(Math.max(0, at - 40), at + 120)}"`);
    return r; // no observation: config stays in force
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
