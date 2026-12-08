// Fitting the wall's pick reasons into the sidebar (review 2026-12-08; CI 2026-12-08 on Linux WebKit, whose wider
// text hid every reason). The first reason always shows: one line if it fits, else two, else shortened at a word
// boundary with an ellipsis to two lines. Every other reason shows whole on one line or not at all. Nothing is cut
// mid-word. DOM measurement only; the texts come from WallSidebar.

const LINES = 2;

/** 'resort report,' -> 'resort report' before the ellipsis. */
const trimEnd = (words: readonly string[]): string => words.join(' ').replace(/[\s,;:·–—(]+$/, '');

/** Fits the first reason in at most two lines, shortening it word by word ('… 5″ in…'). */
function fitFirst(li: HTMLLIElement, text: Text, full: string): void {
  text.data = full;
  li.classList.remove('is-wrap');
  if (li.scrollWidth <= li.clientWidth + 1) return; // one line
  li.classList.add('is-wrap');
  const max = LINES * Number.parseFloat(getComputedStyle(li).lineHeight) + 1;
  const words = full.split(' ');
  while (li.getBoundingClientRect().height > max && words.length > 1) {
    words.pop();
    text.data = `${trimEnd(words)}…`;
  }
}

/** Shows the first reason (fitted) and hides each other one that is wider than its line or below the block's clip. */
export function fitReasons(ul: HTMLUListElement, reasons: readonly string[]): void {
  const items = [...ul.querySelectorAll<HTMLLIElement>('li')];
  for (const li of items) li.hidden = false;
  const first = items[0];
  const text = first?.querySelector('.wall-why-text')?.firstChild;
  if (first && text instanceof Text) fitFirst(first, text, reasons[0] ?? text.data);
  const clip = ul.closest('.wall-pick')?.getBoundingClientRect().bottom ?? Number.POSITIVE_INFINITY;
  const bottom = Math.min(ul.getBoundingClientRect().bottom, clip);
  for (const li of items.slice(1)) {
    li.hidden = li.scrollWidth > li.clientWidth + 1 || li.getBoundingClientRect().bottom > bottom + 0.5;
  }
}
