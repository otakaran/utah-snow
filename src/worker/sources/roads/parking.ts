// Resort lot status in UDOT posts and sign text (spec §5.6 parkingFull). Pure. Read per clause (split on '.', ';' and
// line ends), so 'Snowbird parking is FULL; Alta parking available' marks Snowbird only. assemble.ts lets the newest
// of today's posts that says something definite about a resort decide; a bare mention changes nothing.
import type { ResortId } from '../../../shared/types.ts';

const CLAUSE_RE = /[.;\n]+/;
const NAME = '(ALTA|SNOWBIRD|BRIGHTON|SOLITUDE)(?:RESORT)?';
// 'FULL' or 'AT CAPACITY'. Never 'FULL CLOSURE' / 'FULL ROAD CLOSURE' (a road, not a lot), nor 'nearly full' /
// 'almost at capacity' (filling: RoadStatus has no such state, so it changes nothing).
const NEARLY = '(?<!(?:NEARLY|ALMOST|CLOSE TO|NEAR) )';
const FULL = `(?:${NEARLY}FULL\\b(?! (?:\\w+ )?CLOSURE)|${NEARLY}AT CAPACITY\\b)`;
// 'PARKING IN ALTA IS NOW FULL', 'ALTA SKI AREA PARKING REMAINS AT CAPACITY', 'BRIGHTONRESORT PARKING LOT IS FULL'.
const NAME_FULL_RE = new RegExp(`\\b${NAME}\\b(?=.{0,60}\\b${FULL})`, 'g');
// UDOT's 2026 format '❌ FULL: ALTA SKI AREA AND TOWN OF ALTA PARKING', and 'PARKING IS FULL AT ALTA' (with a lot).
const FULL_NAME_RE = new RegExp(`\\b${FULL}.{0,40}?\\b${NAME}\\b`, 'g');
const NAME_RE = new RegExp(`\\b${NAME}\\b`, 'g');
const LOT_RE = /\bPARKING\b|\bLOTS?\b/;
// A lot with room again, unless negated ('no parking available', 'not available').
const OPEN_RE =
  /\bAVAILABLE\b|\bRE-?OPEN(?:ED|S)?\b|\bOPEN AGAIN\b|\bHAS (?:SPACE|ROOM)\b|\bNO LONGER (?:FULL|AT CAPACITY)\b/;
const NEGATED_RE = /\b(?:NO|NOT|NONE)\b[^.;\n]{0,25}\b(?:AVAILABLE|OPEN)\b/;
// UDOT's reopen notice, only in a post with no other lot status anywhere (full, capacity, sold out, limited, none
// available): on 2026-12-06 'SR-210: Parking update from Alta Ski Area and Town of Alta' carried 'Parking is now
// available' only in its image. 'Sold out' and 'limited' never set the chip themselves.
const UPDATE_RE = /\bPARKING UPDATE\b/;
const STATUS_RE = /\bFULL\b|\bCAPACITY\b|\bSOLD OUT\b|\bLIMITED\b/;

const names = (ms: Iterable<RegExpMatchArray>): ResortId[] =>
  [...ms].map((m) => (m[1] ?? '').toLowerCase() as ResortId);

function fullIn(clause: string): ResortId[] {
  return [
    ...names(clause.matchAll(NAME_FULL_RE)),
    ...(LOT_RE.test(clause) ? names(clause.matchAll(FULL_NAME_RE)) : []),
  ];
}

/** Resorts whose lots uppercased text reports FULL or at capacity. */
export const parkingIn = (upper: string): ResortId[] => [...new Set(upper.split(CLAUSE_RE).flatMap(fullIn))];

/**
 * Resorts whose lots a post (uppercased) reports open again or with room ('ALTA PARKING AVAILABLE'), and not full.
 * 'PARKING UPDATE' counts only when nothing in the post gives another lot status ('Lots remain at capacity').
 */
export function parkingOpenIn(upper: string): ResortId[] {
  const full = new Set(parkingIn(upper));
  const update = !STATUS_RE.test(upper) && !NEGATED_RE.test(upper);
  const open = upper
    .split(CLAUSE_RE)
    .filter((c) => LOT_RE.test(c) && !NEGATED_RE.test(c) && (OPEN_RE.test(c) || (update && UPDATE_RE.test(c))))
    .flatMap((c) => names(c.matchAll(NAME_RE)));
  return [...new Set(open)].filter((r) => !full.has(r));
}
