// UDOT message signs (spec §5.6 "Message signs", C.10). Pure. Keyless pages are message/message2/message3; keyed
// Messages[] entries arrive in the same markup (udot-keyed.ts keyedPage). Canyon times are keyed by text, never by
// page order.
import { decodeEntities, stripHtml } from '../../../shared/num.ts';
import type { Corridor, RoadStatus } from '../../../shared/types.ts';
import { corridorPart, namesRoad, passOnly } from './pass.ts';
import type { Signal } from './raw.ts';

export type SignView = RoadStatus['signs'][number];
export interface SignRow {
  id: string; // keyless DT_RowId, keyed 'ADX--' Id; the configured alias once parse.ts matched the name
  name: string;
  pages: string[]; // raw page markup
  at: string | null;
}

// A travel time: '13min', '13 MIN', '1hr 5min', '2 HR' (UDOT writes hours from 60 min up: '1hr 25min', '2hr 42min').
const TIME = String.raw`(?:(\d+)\s*HRS?(?:\s*(\d+)\s*MINS?)?|(\d+)\s*MINS?)`;
const TRAVEL_LAST_RE = new RegExp(`^${TIME}$`, 'i');
const TRAVEL_LINE_RE = new RegExp(`^(.+?)\\s+${TIME}$`, 'i');
/** Minutes of a TIME match's groups (hours, minutes after hours, minutes alone). */
const minutesOf = (h?: string, hm?: string, m?: string): number =>
  h === undefined ? Number(m) : Number(h) * 60 + Number(hm ?? 0);
const SPEED_RE = /^\d+$/;
// Closure, delay or advisory wording: such a page is advisory text even when a line ends in a duration
// ('CLOSED NEXT 2 HRS', 'EXPECT DELAYS / UP TO 1 HR', 'REOPENS IN 1HR 30MIN' are not trips).
const NOT_TRAVEL_RE =
  /\b(?:CLOS(?:ED|URE|ES|ING)|DELAYS?|NEXT|UP TO|EXPECT|CRASH|ACCIDENT|TRACTION|CHAINS?|REOPEN\w*|AVALANCHE|INTERLODGE|CONGESTION|4WD|AWD)\b/i;
export const SIGN_FLAG_RE = /TRACTION|CHAIN|4WD|AWD|CLOSED|AVALANCHE|INTERLODGE|DELAY|CONGESTION|CRASH|ACCIDENT/i;
const SIGN_TRACTION_RE = /TRACTION|CHAIN|4WD|AWD|4X4/i;
const SIGN_CLOSED_RE = /\b(CANYON|ROAD)\b[^\n]{0,20}\bCLOSED\b|\bCLOSED\b[^\n]{0,20}\b(CANYON|ROAD)\b/i; // not lot status
const SIGN_DELAY_RE = /DELAY|CONGESTION|CRASH|ACCIDENT/i;
const BCC_RE = /BIG\s+COTTONWOOD|\bBCC\b/i;
const LCC_RE = /LITTLE\s+COTTONWOOD|\bLCC\b/i;

const pageLines = (page: string): string[] =>
  page
    .split(/<br\s*\/?>/i)
    .map((s) => decodeEntities(stripHtml(s)).replace(/\s+/g, ' ').trim())
    .filter(Boolean);

/**
 * One page -> lines, travel times and advisory text. A bare number is a speed limit and is ignored; a page with
 * closure, delay or advisory wording has no travel times.
 */
export function parsePage(page: string): { lines: string[]; travel: SignView['travel']; advisory: string[] } {
  const lines = pageLines(page);
  if (lines.some((l) => NOT_TRAVEL_RE.test(l))) {
    return { lines, travel: [], advisory: lines.filter((l) => !SPEED_RE.test(l)) };
  }
  const last = TRAVEL_LAST_RE.exec(lines[lines.length - 1] ?? '');
  if (last && lines.length > 1) {
    return {
      lines,
      travel: [{ dest: lines.slice(0, -1).join(' '), min: minutesOf(last[1], last[2], last[3]) }],
      advisory: [],
    };
  }
  const travel: SignView['travel'] = [];
  const header: string[] = [];
  const advisory: string[] = [];
  for (const line of lines) {
    const m = TRAVEL_LINE_RE.exec(line);
    if (m) travel.push({ dest: [...header, m[1] ?? ''].join(' '), min: minutesOf(m[2], m[3], m[4]) });
    else if (SPEED_RE.test(line)) continue;
    else if (travel.length) advisory.push(line);
    else header.push(line);
  }
  if (!travel.length) advisory.push(...header);
  return { lines, travel, advisory };
}

export function canyonOf(dest: string): 'lcc' | 'bcc' | null {
  if (BCC_RE.test(dest)) return 'bcc';
  if (LCC_RE.test(dest)) return 'lcc';
  return null;
}

/** A sign row -> the RoadStatus view. For the canyon corridors, travel times of the other canyon are dropped. */
export function signView(row: SignRow, corridor: Corridor): SignView {
  const lines: string[] = [];
  const travel: SignView['travel'] = [];
  const adv: string[] = [];
  for (const page of row.pages) {
    const p = parsePage(page);
    lines.push(...p.lines);
    travel.push(...p.travel);
    if (p.advisory.length) adv.push(p.advisory.join(' '));
  }
  const keep =
    corridor === 'lcc' || corridor === 'bcc'
      ? travel.filter((t) => {
          const c = canyonOf(t.dest);
          return c === null || c === corridor;
        })
      : travel;
  return { id: row.id, name: row.name, lines, travel: keep, advisory: adv.length ? adv.join(' / ') : null, at: row.at };
}

/**
 * Pages of the sign that bear corridor state. Pass-only pages never do (pass.ts). A pass page with no
 * message of its own labels the whole sign ('TRACTION DEVICES REQ / EMPIRE PASS', sign 6633) unless the sign names
 * a corridor road; one with its own message ('GUARDSMAN PASS CLOSED') is a separate note beside the other pages.
 */
function statePages(t: string): string {
  const pages = t.split(' / ');
  const pass = pages.map((p) => passOnly(p.toUpperCase()));
  if (!pass.includes(true)) return corridorPart(t);
  if (pages.some((p, i) => pass[i] && !SIGN_FLAG_RE.test(p)) && !namesRoad(t.toUpperCase())) return '';
  return pages.filter((_, i) => !pass[i]).join(' / ');
}

/**
 * Sign advisory text -> crossCheck signal (interlodge, closed, traction, delays, or recorded only).
 * Text that names the other canyon is skipped on lcc/bcc. A seasonal pass (Guardsman, Empire Pass / Marsac) is
 * the road ahead, never the corridor (statePages).
 */
export function signSignal(view: SignView, corridor: Corridor): Signal | null {
  const raw = view.advisory;
  if (!raw || !SIGN_FLAG_RE.test(raw)) return null;
  const canyon = canyonOf(raw);
  if (canyon && (corridor === 'lcc' || corridor === 'bcc') && canyon !== corridor) return null;
  const source = `UDOT sign ${view.id}`;
  const t = statePages(raw);
  if (/INTERLODGE/i.test(t)) return { source, raw, state: 'interlodge' };
  if (SIGN_CLOSED_RE.test(t)) return { source, raw, state: 'closed' };
  if (SIGN_TRACTION_RE.test(t)) return { source, raw, state: 'traction' };
  if (SIGN_DELAY_RE.test(t)) return { source, raw, state: 'delays' };
  return { source, raw, state: 'unknown' };
}
