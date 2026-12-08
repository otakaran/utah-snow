// "Not listed? Add me…": the last option of the header IAmChip and the tracker's "I am" select. Choosing it opens
// '#/tracker?add', where the Crew section focuses its name input (People.tsx) and drops the flag again.
import { ADD_ME_HREF, route } from '../router.ts';

/** The option's select value (person ids never start with '+'). */
export const ADD_ME = '+add-me';
export const ADD_ME_LABEL = 'Not listed? Add me…';

/**
 * Puts the select back on `keep` and opens the tracker's add-a-person input. From the tracker itself it replaces the
 * history entry: the same page with a focused input is not worth a Back press.
 */
export function goAddMe(select: HTMLSelectElement, keep: string): void {
  select.value = keep; // the controlled value did not change, so Preact would leave the option showing
  if (route.peek().name === 'tracker') location.replace(ADD_ME_HREF);
  else location.hash = ADD_ME_HREF;
}
