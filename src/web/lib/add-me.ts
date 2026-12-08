// "Not listed? Add me…": the last option of the header IAmChip and the tracker's "I am" select. Choosing it opens
// '#/tracker?add', where the Crew section focuses its name input (People.tsx) and drops the flag again.
import { ADD_ME_HREF } from '../router.ts';

/** The option's select value (person ids never start with '+'). */
export const ADD_ME = '+add-me';
export const ADD_ME_LABEL = 'Not listed? Add me…';

/** Puts the select back on `keep` and opens the tracker's add-a-person input. */
export function goAddMe(select: HTMLSelectElement, keep: string): void {
  select.value = keep; // the controlled value did not change, so Preact would leave the option showing
  location.hash = ADD_ME_HREF;
}
