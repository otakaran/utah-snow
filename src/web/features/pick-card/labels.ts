// Pure text helpers for the pick card (unit-tested in labels.test.ts). No DOM, no signals.
import { ALTA_BOARD } from '../../../../config/cams/alta.ts';
import { TRIP } from '../../../../config/ikon.ts';
import { STRATEGY } from '../../../../config/strategy.ts';
import type { CapDay } from '../../../shared/caps.ts';
import { remaining } from '../../../shared/caps.ts';
import { formatLocalDate, isBetweenLocal, localDate } from '../../../shared/time.ts';
import type { CapGroupId, PickMember, PickMode, PickResult, Tier } from '../../../shared/types.ts';
import { fmt, type Qty, type Units } from '../../../shared/units.ts';

export const TIER_LABEL: Record<Tier, string> = { deep: 'Deep', good: 'Good', soft: 'Soft', quiet: 'Quiet' };

/** A score with one decimal and a real minus sign, like the reasons: '15.9', '−0.3', '0.0'. */
export function scoreText(v: number): string {
  const t = (Math.round(v * 10) / 10 || 0).toFixed(1);
  return t.startsWith('-') ? `−${t.slice(1)}` : t;
}

/** Snow depth without a trailing '.0' (as the reasons print it): '0″', '1″', '4.2″', '8 cm'; '—' when unknown. */
export function snowQty(inches: number | null | undefined, units: Units): Qty {
  const q = fmt('snow', inches, units);
  const value = q.value.replace(/\.0$/, '');
  return { ...q, value, text: q.text.replace(q.value, value) };
}

/** 'Preview (trip starts Dec 27)'; `short` for the phone band: 'Preview · trip Dec 27'. */
export const previewLabel = (short = false): string => {
  const day = formatLocalDate(TRIP.start, 'md');
  return short ? `Preview · trip ${day}` : `Preview (trip starts ${day})`;
};

/** The band's label, and a short form for phones (`short` null: the long one fits). After the trip the card's title
 * says 'Trip over', and before the first result it may become tomorrow's, so the band only carries the date. */
export function modeLabel(
  r: Pick<PickResult, 'mode' | 'scope' | 'date'> | null,
  now: number,
): { long: string; short: string | null } {
  if (r?.mode === 'preview') return { long: previewLabel(), short: previewLabel(true) };
  // after the trip, and before the first result (which may turn out to be tomorrow's): the date only
  if (!r || r.mode === 'post') return { long: formatLocalDate(now, 'short'), short: null };
  if (r?.mode === 'tomorrow') {
    const day = formatLocalDate(r.date, 'short');
    const long = r.scope === 'me' ? `My pick tomorrow · ${day}` : `Tomorrow's pick · ${day}`;
    return { long, short: `Tomorrow · ${day}` };
  }
  const day = formatLocalDate(now, 'short');
  return r?.scope === 'me'
    ? { long: `My pick · ${day}`, short: null }
    : { long: `Today's pick · ${day}`, short: `Today · ${day}` };
}

/** The day the crew chips edit for a shown result: tomorrow's run edits tomorrow's crew, any other today's. */
export const chipDate = (r: Pick<PickResult, 'mode' | 'date'>, now: number): string =>
  r.mode === 'tomorrow' ? r.date : localDate(now);

/** The crew chips' heading, true for the day the card shows: before the trip the chips set who the Dec 27 preview
 * counts ('Crew for the Dec 27 preview'), never 'Going today'. */
export const crewHeading = (r: Pick<PickResult, 'mode' | 'date'>): string =>
  r.mode === 'tomorrow'
    ? 'Going tomorrow'
    : r.mode === 'preview'
      ? `Crew for the ${formatLocalDate(r.date, 'md')} preview`
      : 'Going today';

/** A reason's short wall form: its parentheticals (sources, signed values) left out, so more fit one line:
 * '0″ overnight (resort report 5:34 AM), 5″ in 24 h' -> '0″ overnight, 5″ in 24 h'. */
export const wallReason = (text: string): string =>
  text
    .replace(/\s*\([^()]*\)/g, '')
    .replace(/\s+([,:])/g, '$1')
    .replace(/\s{2,}/g, ' ')
    .trim();

/** The ★ flag of the pick's resort elsewhere (cards, #/cams, the wall band): a preview is not today's pick. */
export const pickFlag = (mode: PickMode | null | undefined): string =>
  mode === 'preview' ? 'Preview pick' : mode === 'tomorrow' ? "Tomorrow's pick" : "Today's pick";

/** The overnight number's caption: after Alta's 16:00 board clear this morning's report is 'Last night'. */
export const overnightCaption = (nowMs: number): string =>
  isBetweenLocal(nowMs, ALTA_BOARD.clears[1], '24:00') ? 'Last night' : 'Overnight';

/** One plain line on how the score works, built from STRATEGY so it cannot drift (the collapsed block). */
export function scoreExplainer(units: Units): string {
  const t = STRATEGY.tiers;
  const s = (v: number) => snowQty(v, units).text;
  const n = (v: number) => snowQty(v, units).value;
  const half = STRATEGY.extra24Weight === 0.5 ? 'half' : `${STRATEGY.extra24Weight} ×`;
  return (
    `Score ≈ fresh snow in inches (overnight + ${half} the rest of the 24 h) × resort factor, minus drive, ` +
    `capped-day and parking costs. Quiet < ${s(t.soft)}, Soft ${n(t.soft)}–${s(t.good)}, ` +
    `Good ${n(t.good)}–${s(t.deep)}, Deep ${s(t.deep)}+.`
  );
}

/** The §10.3 day-cost reason ('Spends 1 Alta/Snowbird day each (crew min 4 → 3): …'). */
export const isDayCost = (reason: string): boolean => reason.startsWith('Spends ');

/** A reason that carries a signed score effect, e.g. 'SR-210 closed …, ETO 9:30 AM (−2)'. */
const SIGNED = /\([−+-]\d/;

/** The one reason an alternative shows: a scored effect first, then the day cost, then the first reason. */
export function altReason(reasons: readonly string[]): string {
  return reasons.find((r) => SIGNED.test(r)) ?? reasons.find(isDayCost) ?? reasons[0] ?? '';
}

export interface MemberCost {
  id: string;
  name: string;
  before: number;
  after: number;
}

/** Each member's remaining days in a capped group before and after today ('Ana 4 → 3'); [] for unlimited. */
export function memberCosts(
  members: readonly PickMember[],
  days: readonly CapDay[],
  g: CapGroupId,
  date: string,
  spends: number,
): MemberCost[] {
  const out: MemberCost[] = [];
  for (const m of members) {
    const before = remaining(days, m.id, g, { excludeDate: date });
    if (!Number.isFinite(before)) return [];
    out.push({ id: m.id, name: m.name, before, after: before - spends });
  }
  return out;
}

/** 'Otakar, Ana, Kuba (board)' for the crew line; unknown modes get '(ski/board?)'. A no-break space keeps the
 * mode on its name's line. */
export function crewNames(members: readonly PickMember[]): string {
  const mode = { board: '\u00a0(board)', unknown: '\u00a0(ski/board?)', ski: '' } as const;
  return members.map((m) => `${m.name}${mode[m.mode]}`).join(', ');
}

/** Each night against the tallest plausible one, 0..1 (a 6″ floor keeps a 1″ night from looking deep): the ridge
 * chart's peak heights and snow lines. A dry or unknown night is 0. */
export function peakShares(values: readonly (number | null)[], floorIn = 6): number[] {
  const top = Math.max(floorIn, ...values.map((v) => v ?? 0));
  return values.map((v) => (v === null || !Number.isFinite(v) || v <= 0 ? 0 : Math.min(1, v / top)));
}
