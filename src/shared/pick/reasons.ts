// Reason-line text of the pick (spec §10.3). Snow and wind go through units.ts; penalties and bonuses are score
// points in inches and print as '(−3.2)' / '(+2)'.
import { CAP_GROUPS } from '../../../config/ikon.ts';
import { STRATEGY } from '../../../config/strategy.ts';
import { formatClock, formatLocalDate, zonedToUtc } from '../time.ts';
import type { CapGroupId, PickFresh } from '../types.ts';
import { fmt, type Units } from '../units.ts';
import type { DayTerm, GroupState } from './threshold.ts';

/** 1 dp, no trailing '.0': 3.35 -> '3.4', 2 -> '2'. */
export function num1(v: number): string {
  const r = Math.round(v * 10) / 10;
  return String(r === 0 ? 0 : r);
}

/** '(−3.2)' / '(+2)' with a real minus sign. */
export const signed = (v: number): string => `(${v < 0 ? '−' : '+'}${num1(Math.abs(v))})`;

/** Snow depth in the chosen units without a trailing '.0': '14″', '3″', '4.2″', '8 cm'. */
export const snow = (inches: number, units: Units): string =>
  fmt('snow', inches, units).text.replace(/\.0(?=\D|$)/, '');

export const wind = (mph: number, units: Units): string => fmt('wind', mph, units).text;

/** 'Eva', 'Eva and Petr', 'Eva, Petr and Jan'. */
export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

/** Local 'HH:MM' on `date` as '9:30 AM'. */
export const clockAt = (date: string, hm: string): string => formatClock(zonedToUtc(`${date} ${hm}`) ?? Number.NaN);

const label = (g: CapGroupId): string => CAP_GROUPS[g].label;

/** The figure a line prints: a forecast's own NWS number (snowLine says what it counts as), else the input. */
export const shownIn = (f: PickFresh): number => f.forecastIn ?? f.overnightIn;

/**
 * '14″ overnight (resort report 6:05 AM), 17″ in 24 h + 3″ forecast today'. Snowbird's figure is its 24 h total
 * ('14″ in 24 h (…)') and Deer Valley's the base/summit average, so the line says what the number is. A forecast
 * prints the NWS number the hero shows and what it counts as: '3″ tonight (NWS forecast issued 5:46 PM), counts as
 * 2.4″ (forecast ×0.8)', so a 3″ hero beside a Quiet tier explains itself.
 */
export function snowLine(f: PickFresh, tomorrow: boolean, units: Units, lastNight = false): string {
  if (f.source === 'none') return tomorrow ? 'No forecast for tonight' : 'No overnight snow data';
  const counts = `, counts as ${snow(f.overnightIn, units)} (forecast ×${STRATEGY.forecastDiscount})`;
  const disc = f.source === 'forecast' && shownIn(f) > 0 ? counts : '';
  const night = tomorrow ? 'tonight' : lastNight ? 'last night' : 'overnight'; // the hero's caption word
  const what = f.basis === '24h' ? 'in 24 h' : f.basis === 'avg' ? `${night}, base/summit average` : night;
  const head = `${snow(shownIn(f), units)} ${what} (${f.label})${disc}`;
  const extra = f.extraIn > 0 ? `, ${snow(f.overnightIn + f.extraIn, units)} in 24 h` : '';
  const day = f.dayIn > 0 ? ` + ${snow(f.dayIn, units)} forecast ${tomorrow ? 'tomorrow' : 'today'}` : '';
  return `${head}${extra}${day}`;
}

export interface DayLineCtx {
  eff: number;
  sx: number;
  crewMin: boolean; // crew scope with several members: '(crew min 7 → 6)' instead of '(7 → 6 left)'
  units: Units;
  picked?: boolean; // the pick's own line: a day below its save-threshold is spent, not saved
}

/** The day-cost line: unlimited, use-it-or-lose-it, spends a day, or saving the day ('Spends … below' when picked). */
export function dayLine(g: CapGroupId, st: GroupState, term: DayTerm, c: DayLineCtx): string {
  const R = st.remaining;
  const left = c.crewMin ? `crew min ${R} → ${R - 1}` : `${R} → ${R - 1} left`;
  if (term.kind === 'free') return `${label(g)} is unlimited – no day cost`;
  if (term.kind === 'use') {
    const days = `${R} ${label(g)} day${R === 1 ? '' : 's'} left`;
    const sx = num1(c.sx);
    return `Use-it-or-lose-it: ${days} vs ~${sx} ski day${sx === '1' ? '' : 's'} ${signed(term.value)}`;
  }
  if (term.kind === 'spend') {
    return `Spends 1 ${label(g)} day (${left}): ${snow(c.eff, c.units)} ≥ save-threshold ${snow(st.threshold, c.units)}`;
  }
  // Rounded up to 0.1″ so '<' holds as printed (2.5″ against 2.51 reads '< 2.6″', not '< 2.5″').
  const T = snow(Math.ceil(st.threshold * 10 - 1e-9) / 10, c.units);
  const eff = snow(c.eff, c.units);
  if (c.picked)
    return `Spends 1 ${label(g)} day below its save-threshold (${left}): ${eff} < ${T} ${signed(term.value)}`;
  return `Saving ${label(g)}: ${eff} < save-threshold ${T} ${signed(term.value)}`;
}

/** '{names} has 0 Alta/Snowbird days left'. */
export function zeroDaysLine(names: readonly string[], g: CapGroupId): string {
  const who = names.length ? `${joinNames(names)} ${names.length === 1 ? 'has' : 'have'} ` : '';
  return `${who}0 ${label(g)} days left`;
}

/** Before the trip the pick runs for its first day on today's snow ('Preview for Dec 27 on today's snow; bookings
 * not checked'). It used to say "resorts not open yet", which was wrong from the first opening on. */
export const previewReason = (tripStart: string): string =>
  `Preview for ${formatLocalDate(tripStart, 'md')} on today's snow; bookings not checked`;
