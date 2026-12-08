// Whole-resort, all-day closure in a staff banner (review 2026-12-08): a tight positive matcher. The subject must be
// the resort itself ('the resort', 'the mountain', 'we', 'all lifts', 'no lifts', bare 'lifts' or its own name), or a
// bare 'Closed today' with no list after it. A named lift, run or area, a time ('until 11 AM', 'at 9', 'by noon'), a
// delay or a late opening is never a closure, and neither is 'closed for the season' or 'closed to uphill'. When in
// doubt the verdict is "not a closure": the banner still shows on the alert line, and the lift rule turns the word
// red 45 min after first chair if nothing runs. Each sentence is read on its own. Pure.

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** A clock time, a delay or a late opening anywhere in the sentence: not an all-day closure. */
const PARTIAL =
  /\b(?:until|before|at|by|after|from)\s+(?:\d{1,2}(?::\d{2})?\s*(?:a\.?m\.?|p\.?m\.?)?|noon|midday)\b|\bdelay(?:ed|s)?\b|\blate\s+(?:opening|start)\b|\bfor\s+the\s+season\b|\b(?:to|for)\s+(?:uphill|hiking|sledding|skinning)\b/i;

/** What may follow the verb of a whole-resort closure: the day, a reason, the end of the sentence, never an object. */
const TAIL = String.raw`(?=\s*(?:$|[.,;!)]|today\b|tomorrow\b|tonight\b|all\s+day\b|for\s+the\s+day\b|due\b|because\b|until\s+further\s+notice\b|on\s+\w+day\b|\w+day\b))`;

function sentenceCloses(s: string, subject: string): boolean {
  if (PARTIAL.test(s)) return false;
  const closed = new RegExp(
    String.raw`(?:^|[\s,:])${subject}\s+(?:(?:is|are|will\s+be|remains?|will\s+remain)\s+)?closed\b${TAIL}`,
    'i',
  );
  const notOpen = new RegExp(
    String.raw`(?:^|[\s,:])${subject}\s+(?:will\s+not|won['’]t|cannot|can['’]t|do(?:es)?\s+not)\s+(?:be\s+)?(?:open|opening|operate|operating|run|running)\b${TAIL}`,
    'i',
  );
  const noLifts = new RegExp(
    String.raw`(?:^|[\s,:])no\s+lifts?\s+(?:(?:are|will\s+be|will)\s+)?(?:open|opening|operate|operating|run|running|spinning)\b${TAIL}`,
    'i',
  );
  const bare =
    /^\s*(?:the\s+resort\s+is\s+)?closed\s+(?:today|for\s+the\s+day|all\s+day)\s*(?:$|[.!]|due\b|because\b)/i;
  return closed.test(s) || notOpen.test(s) || noLifts.test(s) || bare.test(s);
}

/** The banners say the whole resort is closed for the day (or, for a dated banner, on its day). */
export function closureNotice(alerts: readonly string[] | null | undefined, resortName: string): boolean {
  const name = esc(resortName).replace(/\s+/g, String.raw`\s+`);
  const subject = String.raw`(?:the\s+)?(?:resort|mountain|ski\s+area|we|all\s+(?:lifts|terrain)|lifts|${name}(?:\s+(?:ski\s+area|resort|mountain))?)`;
  return (alerts ?? []).some(
    (a) => typeof a === 'string' && a.split(/(?<=[.!?])\s+/).some((s) => sentenceCloses(s, subject)),
  );
}
