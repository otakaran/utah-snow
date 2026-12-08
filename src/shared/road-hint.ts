// Resort free text about the access road -> a RoadState hint (spec §5.4 roadHint, §5.6). The roads job owns road
// state; these hints only feed its crossChecks, so every resort parser shares this one conservative reading,
// worded like roads/classify.ts: a future closure ('will close'), a future interlodge ('Interlodge possible tonight')
// or a lifted restriction never reads as closed, interlodge or traction, and anything unclear is 'unknown'. Pure.
import type { RoadState } from './types.ts';

const INTERLODGE_RE = /\binterlodge\b/i;
const SENTENCE_RE = /[.!?;\n]+/;
// A current interlodge: 'in effect' / 'in place', 'under interlodge', 'currently in interlodge', '… until 9 AM'.
const NOW_RE =
  /\binterlodge\s+(?:is\s+)?(?:now\s+)?(?:in effect|in place|on)\b|\b(?:now|currently)\s+(?:in\s+)?interlodge\b|\bunder\s+interlodge\b|\buntil\s+(?:about\s+|around\s+|roughly\s+|approximately\s+)?\d/i;
// A future word next to 'interlodge', unless it is about a current one's end ('may lift', 'expected to remain').
const FUTURE =
  '(?:possible|possibly|expected|likely|may|could|will be|anticipated|potential)(?!\\s+(?:to\\s+)?(?:be\\s+)?(?:lift(?:ed)?|end(?:ed)?|remain|continue|extend(?:ed)?|re-?open(?:ed)?|open(?:ed)?)\\b)';
const FUTURE_RE = new RegExp(
  `\\binterlodge\\b[^.!?;\\n]{0,25}\\b${FUTURE}|\\b${FUTURE}\\b[^.!?;\\n]{0,25}\\binterlodge\\b`,
  'i',
);
const LATER_RE = /\b(?:tonight|tomorrow|this (?:evening|afternoon)|later today)\b/i;

// 'Interlodge has been lifted', 'Alta lifted interlodge'; never 'will be lifted at 8 AM' (still on until then).
const LIFTED_RE =
  /\b(?:interlodge|traction law|restrictions?|closure)\b[^.\n]{0,40}\b(?<!will be )(?:lifted|has ended)\b|\blifted (?:the )?interlodge\b/i;

/**
 * Some sentence says interlodge is on now (or just 'Interlodge'): not lifted, and not only that it may come. A
 * future word makes a sentence future unless it also says the interlodge is on or until when ('likely until 9 AM'),
 * outside tonight or tomorrow ('possible tonight until 2 AM' stays future). Sentence by sentence, so 'Snowbird
 * remains under interlodge' wins over 'The Town of Alta lifted interlodge' in the same alert.
 */
const interlodgeNow = (text: string): boolean =>
  text
    .split(SENTENCE_RE)
    .some(
      (s) =>
        INTERLODGE_RE.test(s) && !LIFTED_RE.test(s) && (!FUTURE_RE.test(s) || (NOW_RE.test(s) && !LATER_RE.test(s))),
    );
const SCHEDULED_RE = /\bwill (?:be )?(?:temporarily )?clos(?:e|ed)\b/i;
const CLOSED_RE = /\bclosed\b|\bfull (?:canyon )?closure\b/i;
const NO_TRACTION_RE =
  /\bno (?:traction|chain)|\btraction (?:law |restrictions? )?(?:is |are |has been |have been )?(?:lifted|not)\b/i;
const TRACTION_RE = /traction|chains?\b|4x4|4wd|awd/i;
const OPEN_RE = /\bopen\b/i;

/** 'Interlodge in effect' -> interlodge, 'Closed: avalanche control' -> closed, '4x4 or Chains Req' -> traction. */
export function roadHintState(text: string): RoadState {
  if (interlodgeNow(text)) return 'interlodge'; // a current interlodge anywhere in the alert wins
  const lifted = LIFTED_RE.test(text);
  if (SCHEDULED_RE.test(text)) return 'unknown';
  if (CLOSED_RE.test(text)) return 'closed';
  if (lifted || NO_TRACTION_RE.test(text)) return 'open';
  if (TRACTION_RE.test(text)) return 'traction';
  return OPEN_RE.test(text) ? 'open' : 'unknown';
}
