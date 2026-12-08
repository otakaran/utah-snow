// Seasonal roads over the ridge, closed or chained all winter and never the way to a resort: Guardsman Pass (SR-190
// above GUARDSMAN_MP) and Empire Pass / Marsac Ave (SR-224 between EMPIRE_MP). Pure; read by classify.ts (posts),
// signs.ts and traffic.ts (events), so one rule decides everywhere which text bears corridor state.
//
// Text (a sentence, a sign page, an event) that names a pass is about the corridor's canyon when, in this order:
// 1. it states a milepost: below GUARDSMAN_MP on SR-190, outside EMPIRE_MP on SR-224 (else it is the pass);
// 2. not when it marks the pass segment: 'from|between <Brighton|Deer Valley|the gate|pass> to|and <pass|…>', or
//    '<pass> … at|near|above|beyond|past <the gate|Brighton|Deer Valley>';
// 3. season wording ('for the season|winter', 'seasonal', 'winter closure') marks only the clause naming the pass
//    (clauses split on ';' and ' and '): the text is the canyon when another clause names the corridor ('SR-190 is
//    CLOSED at the mouth and Guardsman Pass remains closed for the season'), else the pass;
// 4. when it names the corridor as such (I-80, Parleys, SR-210, Big/Little Cottonwood, …) or a closure point
//    'closed|closure at|above|below|near|from <place>' ('closed at Solitude…, no access to Guardsman Pass'); not
//    when the pass is the subject ('Guardsman Pass is closed');
// 5. when it still names a place on the corridor (ambiguous: a missed closure sends the crew into a closed canyon,
//    a false one only costs a pick). With none of these it is the pass ('Empire Pass/Marsac Avenue (SR-224)').
import { EMPIRE_MP, GUARDSMAN_MP } from '../../../../config/roads.ts';

const PASS = '(?:GUARDSMAN|EMPIRE PASS|MARSAC)';
const PASS_RE = new RegExp(`\\b${PASS}\\b`);
// Corridor roads named as such.
const ROAD_RE =
  /\bI-?\s?80\b|PARLEY|KIMBALL|\bUS-?\s?40\b|\bSR-?\s?248\b|\bSR[-\s]?2(?:09|10)\b|HIGHWAY 210|(?:LITTLE|BIG) COTTONWOOD|\b[LB]CC\b|\bBOTH CANYONS\b|\bI-?\s?84\b|WEBER|\bSR-?\s?167\b|TRAPPERS|\bSR-?\s?226\b|SNOWBASIN|\bUS-?\s?89\b/;
// Where the canyon road meets the pass road (Brighton's loop, Deer Valley under Marsac), and places below them.
const GATE = '(?:THE GATE|GATE|BRIGHTON|DEER VALLEY)';
const PLACE = '(?:SOLITUDE|BRIGHTON|SILVER FORK|SPRUCES|CARDIFF|STORM MOUNTAIN|MOUTH|PARK CITY|DEER VALLEY)';
const PLACE_RE = new RegExp(`\\b${PLACE}\\b`);
const SPAN_RE = new RegExp(
  `\\b(?:FROM|BETWEEN)\\s+(?:THE\\s+)?(?:${GATE}|${PASS})\\b[^.\\n]{0,40}?\\b(?:TO|AND)\\s+(?:THE\\s+)?(?:${PASS}|${GATE})\\b`,
);
const LOCATED_RE = new RegExp(`\\b${PASS}\\b[^.\\n]{0,60}?\\b(?:AT|NEAR|ABOVE|BEYOND|PAST)\\s+(?:THE\\s+)?${GATE}\\b`);
const SEASON_RE = /\bFOR THE (?:SEASON|WINTER)\b|\bSEASONAL(?:LY)?\b|\bWINTER CLOSURE\b/;
const CLAUSE_RE = /;|\s+AND\s+/;
const CLOSURE_AT_RE = new RegExp(
  `\\b(?:CLOSED|CLOSURE|CLOSES|CLOSING)\\b[^.\\n]{0,20}?\\b(?:AT|ABOVE|BELOW|NEAR|FROM)\\s+(?:THE\\s+)?${PLACE}\\b`,
);
const SUBJECT_RE = new RegExp(`^[^A-Z0-9]*(?:(?:SR|I|US)[-\\s]?\\d+\\s*[:–-]\\s*)?(?:THE\\s+)?${PASS}\\b`);
const SR190_RE = /\bSR[-\s]?190\b/;
const MP_RE =
  /\bSR[-\s]?(190|224)\b[^.\n]{0,40}?\b(?:MP|MILE ?POSTS?)\s*(\d+(?:\.\d+)?)(?:\s*(?:-|TO)\s*(\d+(?:\.\d+)?))?/;

/** Rule 1: a stated SR-190 / SR-224 milepost (range) says canyon (true) or pass (false); null without one. */
function milepost(upper: string): boolean | null {
  const m = MP_RE.exec(upper);
  if (!m) return null;
  const mps = [m[2], m[3]].filter((v): v is string => v !== undefined).map(Number);
  if (m[1] === '190') return Math.min(...mps) < GUARDSMAN_MP;
  return mps.some((mp) => mp < EMPIRE_MP.from || mp > EMPIRE_MP.to);
}

/** Rules 1-5 for uppercased text that names a pass: true = it is about the corridor's canyon. */
function canyon(upper: string): boolean {
  const mp = milepost(upper);
  if (mp !== null) return mp;
  if (SPAN_RE.test(upper) || LOCATED_RE.test(upper)) return false;
  const clauses = upper.split(CLAUSE_RE);
  const season = clauses.filter((c) => PASS_RE.test(c) && SEASON_RE.test(c));
  if (season.length) return clauses.some((c) => !season.includes(c) && (namesRoad(c) || CLOSURE_AT_RE.test(c)));
  if (ROAD_RE.test(upper) || CLOSURE_AT_RE.test(upper)) return true;
  if (SUBJECT_RE.test(upper.trim())) return false;
  return PLACE_RE.test(upper);
}

/**
 * Uppercased text names a corridor road of its own. With a pass named, the rules above decide; without one, any
 * corridor road, SR-190 ('SR-190 UPDATE') or corridor place counts, and a bare 'SR-224' heading stays neutral.
 */
export function namesRoad(upper: string): boolean {
  if (PASS_RE.test(upper)) return canyon(upper);
  return ROAD_RE.test(upper) || SR190_RE.test(upper) || PLACE_RE.test(upper);
}

/** Uppercased text names a seasonal pass and is not about the corridor (rules above): it never bears state. */
export const passOnly = (upper: string): boolean => PASS_RE.test(upper) && !canyon(upper);

/**
 * Text without the clauses that put a pass under season wording ('…; Guardsman Pass closed for the season'), so
 * a canyon sentence's state comes from its canyon clauses only. Text that is all pass clauses is returned whole.
 */
export function corridorPart(text: string): string {
  const clauses = text.split(/;|\s+and\s+/i);
  const keep = clauses.filter((c) => !(PASS_RE.test(c.toUpperCase()) && SEASON_RE.test(c.toUpperCase())));
  return keep.length && keep.length < clauses.length ? keep.join('; ') : text;
}
