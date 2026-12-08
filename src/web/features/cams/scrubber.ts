// Pure scrubber logic (spec §6.3, §8.3): the list URL, the step (15 min on phones and in data saver), index moves
// that skip frames whose image failed, the 3-frame lookahead to preload and where markers sit on the track.
import type { StakeFramesBody } from '../../../shared/types.ts';

export const SCRUB_HOURS = 24;
export const LOOKAHEAD = 3;

/** Phones and data saver scrub every 15 min; everything else every 5. */
export const scrubStep = (phone: boolean, saver: boolean): 5 | 15 => (phone || saver ? 15 : 5);

export const framesUrl = (camId: string, step: 5 | 15, hours = SCRUB_HOURS): string =>
  `/api/stake/${encodeURIComponent(camId)}/frames?hours=${hours}&step=${step}`;

/** The response looks like a StakeFramesBody (frames with numeric t and string URLs). */
export function isFramesBody(v: unknown): v is StakeFramesBody {
  const b = v as Partial<StakeFramesBody> | null;
  return (
    typeof b === 'object' &&
    b !== null &&
    Array.isArray(b.frames) &&
    Array.isArray(b.markers) &&
    b.frames.every((f) => typeof f?.t === 'number' && typeof f.thumb === 'string' && typeof f.full === 'string')
  );
}

/** The next index from `i` in direction `dir` that is not known broken, or null at the end of the list. */
export function stepIndex(i: number, dir: 1 | -1, n: number, bad: ReadonlySet<number>): number | null {
  for (let j = i + dir; j >= 0 && j < n; j += dir) if (!bad.has(j)) return j;
  return null;
}

/** ← → Home End -> the new index and travel direction, or null for other keys (and at the ends). */
export function keyMove(
  key: string,
  i: number,
  n: number,
  bad: ReadonlySet<number>,
): { i: number; dir: 1 | -1 } | null {
  const to =
    key === 'ArrowLeft'
      ? stepIndex(i, -1, n, bad)
      : key === 'ArrowRight'
        ? stepIndex(i, 1, n, bad)
        : key === 'Home'
          ? stepIndex(-1, 1, n, bad)
          : key === 'End'
            ? stepIndex(n, -1, n, bad)
            : null;
  if (to === null || to === i) return null;
  return { i: to, dir: key === 'ArrowLeft' || key === 'End' ? -1 : 1 };
}

/** Up to LOOKAHEAD indices after `i` in the travel direction, skipping broken frames: the only ones preloaded. */
export function lookahead(i: number, dir: 1 | -1, n: number, bad: ReadonlySet<number>, k = LOOKAHEAD): number[] {
  const out: number[] = [];
  for (let j = stepIndex(i, dir, n, bad); j !== null && out.length < k; j = stepIndex(j, dir, n, bad)) out.push(j);
  return out;
}

/** The index of the frame nearest to `t` (frames oldest first), or -1 for an empty list. */
export function nearestIndex(frames: readonly { t: number }[], t: number): number {
  let best = -1;
  let gap = Number.POSITIVE_INFINITY;
  frames.forEach((f, i) => {
    const d = Math.abs(f.t - t);
    if (d < gap) {
      best = i;
      gap = d;
    }
  });
  return best;
}

/**
 * Where a marker sits: the nearest frame (the slider is index-based) and its place on the track in percent. A 'clear'
 * marker takes the first frame at or after its time and a 'pre-clear' one the last frame at or before it: the nearest
 * frame put both on one dot, so "Cleared" opened the uncleared board (or "Before clear" the cleared one).
 */
export function markerSpot(
  frames: readonly { t: number }[],
  t: number,
  kind?: string,
): { i: number; pct: number } | null {
  const first = frames[0]?.t;
  const last = frames.at(-1)?.t;
  if (first === undefined || last === undefined || t < first || t > last) return null;
  const i =
    kind === 'clear'
      ? frames.findIndex((f) => f.t >= t)
      : kind === 'pre-clear'
        ? frames.findLastIndex((f) => f.t <= t)
        : nearestIndex(frames, t);
  return { i, pct: frames.length > 1 ? (i / (frames.length - 1)) * 100 : 100 };
}

/** Markers closer than this (px centre to centre) are pushed apart, so two dots read as two marks. */
export const MARK_MIN_GAP_PX = 14;

/**
 * Pixel offsets that push neighbouring markers (`xs`: centres in px, any order) apart to at least `min`: each pair
 * that is too close moves half the shortfall away from the other. Offsets are returned in `xs` order.
 */
export function markNudge(xs: readonly number[], min = MARK_MIN_GAP_PX): number[] {
  const order = xs.map((x, k) => ({ x, k })).sort((a, b) => a.x - b.x);
  const off = xs.map(() => 0);
  for (let j = 1; j < order.length; j++) {
    const a = order[j - 1] as { x: number; k: number };
    const b = order[j] as { x: number; k: number };
    const short = min - (b.x - a.x);
    if (short <= 0) continue;
    off[a.k] = (off[a.k] ?? 0) - short / 2;
    off[b.k] = (off[b.k] ?? 0) + short / 2;
  }
  return off;
}

/** The median gap between consecutive frames in whole minutes (the real spacing, not the requested step); null < 2. */
export function frameGapMin(frames: readonly { t: number }[]): number | null {
  if (frames.length < 2) return null;
  const gaps = frames
    .slice(1)
    .map((f, i) => f.t - (frames[i] as { t: number }).t)
    .sort((a, b) => a - b);
  const mid = gaps.length / 2;
  const median =
    gaps.length % 2 ? (gaps[Math.floor(mid)] as number) : ((gaps[mid - 1] as number) + (gaps[mid] as number)) / 2;
  return Math.round(median / 60_000);
}
