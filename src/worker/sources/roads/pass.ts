// Seasonal roads over the ridge, closed or chained all winter and never the way to a resort: Guardsman Pass (SR-190
// above GUARDSMAN_MP) and Empire Pass / Marsac Ave (SR-224 MP 2-5). Pure; read by classify.ts (posts), signs.ts and
// traffic.ts (events), so one rule decides everywhere which text bears corridor state.
import { GUARDSMAN_MP } from '../../../../config/roads.ts';

const GUARDSMAN_RE = /\bGUARDSMAN\b|\bEMPIRE PASS\b|\bMARSAC\b/;
// Corridor roads a message may name beside a pass. Never SR-224 or Deer Valley (Empire Pass is SR-224 MP 2-5 above
// Deer Valley); SR-190 only without a pass or at a milepost below GUARDSMAN_MP (namesRoad).
const ROAD_RE =
  /\bI-?\s?80\b|PARLEY|KIMBALL|\bUS-?\s?40\b|\bSR-?\s?248\b|\bSR[-\s]?2(?:09|10)\b|HIGHWAY 210|(?:LITTLE|BIG) COTTONWOOD|\b[LB]CC\b|\bBOTH CANYONS\b|\bI-?\s?84\b|WEBER|\bSR-?\s?167\b|TRAPPERS|\bSR-?\s?226\b|SNOWBASIN|\bUS-?\s?89\b/;
const SR190_RE = /\bSR[-\s]?190\b/;
const SR190_MP_RE = /\bSR[-\s]?190\b[^.\n]{0,40}?\b(?:MP|MILE ?POSTS?)\s*(\d+(?:\.\d+)?)/;

/** Uppercased text names a corridor road of its own ('I-80 PARLEYS CANYON', 'SR-190 UPDATE', 'SR-190 MP 12'). */
export function namesRoad(upper: string): boolean {
  if (ROAD_RE.test(upper)) return true;
  if (!SR190_RE.test(upper)) return false;
  const mp = SR190_MP_RE.exec(upper)?.[1];
  return mp === undefined ? !GUARDSMAN_RE.test(upper) : Number(mp) < GUARDSMAN_MP;
}

/**
 * Uppercased text (a sentence, a sign page, an event) is about a seasonal pass only: it names Guardsman, Empire Pass
 * or Marsac and no corridor road of its own. Such text never bears corridor state.
 */
export const passOnly = (upper: string): boolean => GUARDSMAN_RE.test(upper) && !namesRoad(upper);
