// Seasonal roads over the ridge, closed or chained all winter and never the way to a resort: Guardsman Pass (SR-190
// above GUARDSMAN_MP) and Empire Pass / Marsac Ave (SR-224 between EMPIRE_MP). Pure; read by classify.ts (posts),
// signs.ts and traffic.ts (events), so one rule decides everywhere which text bears corridor state. Where a text
// could mean the canyon or the pass, it counts as the canyon: a false closure costs a pick, a missed one a drive
// into a closed canyon.
import { EMPIRE_MP, GUARDSMAN_MP } from '../../../../config/roads.ts';

const GUARDSMAN_RE = /\bGUARDSMAN\b|\bEMPIRE PASS\b|\bMARSAC\b/;
// Corridor roads a message may name beside a pass.
const ROAD_RE =
  /\bI-?\s?80\b|PARLEY|KIMBALL|\bUS-?\s?40\b|\bSR-?\s?248\b|\bSR[-\s]?2(?:09|10)\b|HIGHWAY 210|(?:LITTLE|BIG) COTTONWOOD|\b[LB]CC\b|\bBOTH CANYONS\b|\bI-?\s?84\b|WEBER|\bSR-?\s?167\b|TRAPPERS|\bSR-?\s?226\b|SNOWBASIN|\bUS-?\s?89\b/;
// Places on a corridor below a pass: Big Cottonwood up to Brighton, Park City and Deer Valley under Empire Pass.
const PLACE_RE =
  /\bSOLITUDE\b|\bBRIGHTON\b|\bSILVER FORK\b|\bSPRUCES\b|\bCARDIFF\b|\bSTORM MOUNTAIN\b|\bMOUTH\b|\bPARK CITY\b|\bDEER VALLEY\b/;
// The pass routes themselves: SR-190 (Big Cottonwood, then Guardsman Pass Rd), SR-224 (Marsac, then Empire Pass).
const PASS_ROUTE_RE = /\bSR[-\s]?(?:190|224)\b/;
const SR190_RE = /\bSR[-\s]?190\b/;
const MP_RE =
  /\bSR[-\s]?(190|224)\b[^.\n]{0,40}?\b(?:MP|MILE ?POSTS?)\s*(\d+(?:\.\d+)?)(?:\s*(?:-|TO)\s*(\d+(?:\.\d+)?))?/;

/** The route's stated milepost (range) lies below Guardsman Pass on SR-190, or outside Empire Pass on SR-224. */
function corridorMilepost(upper: string): boolean {
  const m = MP_RE.exec(upper);
  if (!m) return false;
  const mps = [m[2], m[3]].filter((v): v is string => v !== undefined).map(Number);
  if (m[1] === '190') return Math.min(...mps) < GUARDSMAN_MP;
  return mps.some((mp) => mp < EMPIRE_MP.from || mp > EMPIRE_MP.to);
}

/**
 * Uppercased text names a corridor road of its own: 'I-80 PARLEYS CANYON'; SR-190 or a place without a pass
 * ('SR-190 UPDATE'); at a corridor milepost ('SR-190 MP 12'); with a place below the pass ('SR-190 IS CLOSED AT
 * SOLITUDE, NO ACCESS TO GUARDSMAN PASS'); or such a place named before the pass ('THE ROAD IS CLOSED ABOVE SOLITUDE
 * TO BRIGHTON AND GUARDSMAN PASS'). A place after the pass only locates it ('GUARDSMAN PASS CLOSED AT BRIGHTON').
 */
export function namesRoad(upper: string): boolean {
  if (ROAD_RE.test(upper)) return true;
  const pass = upper.search(GUARDSMAN_RE);
  if (pass < 0) return SR190_RE.test(upper) || PLACE_RE.test(upper); // a bare 'SR-224' heading stays neutral
  const place = upper.search(PLACE_RE);
  if (place >= 0 && (place < pass || PASS_ROUTE_RE.test(upper))) return true;
  return corridorMilepost(upper);
}

/**
 * Uppercased text (a sentence, a sign page, an event) is about a seasonal pass only: it names Guardsman, Empire Pass
 * or Marsac and no corridor road of its own. Such text never bears corridor state.
 */
export const passOnly = (upper: string): boolean => GUARDSMAN_RE.test(upper) && !namesRoad(upper);
