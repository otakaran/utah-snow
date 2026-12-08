// The pick's explanations beyond its own score (spec §10.3; review pick#00, #02-#04). Text only: nothing here
// changes a score. The pick's day line names a below-threshold day as spent; a tie-band pick that is not the top by
// net says why it still wins; a resort excluded with more snow says why it is out; and a Deer Valley day held back
// only by the reservation gets a booking nudge when its shadow score beats the pick by more than tieEps.
import { RESORTS } from '../../../config/resorts.ts';
import { STRATEGY } from '../../../config/strategy.ts';
import { group } from '../caps.ts';
import type { RankedResort } from '../types.ts';
import { type Ctx, crewMin, lackingDvLift } from './crew.ts';
import { effOf } from './fresh.ts';
import { type Scored, score } from './rank.ts';
import { dayLine, joinNames, num1, shownIn, snow } from './reasons.ts';
import { dayTerm } from './threshold.ts';

const EPS = 1e-9;
const name = (r: RankedResort['resort']): string => RESORTS[r].name;

/** The pick spends a day below its save-threshold: its day line says so ('Spends 1 … below its save-threshold'). */
export function pickDayLine(ctx: Ctx, top: RankedResort): void {
  if (top.cls !== 2) return;
  const g = group(top.resort);
  const st = ctx.groups[g];
  const c = { eff: top.eff, sx: ctx.sx, crewMin: crewMin(ctx), units: ctx.units, picked: true };
  top.reasons[1] = dayLine(g, st, dayTerm(g, top.eff, st), c); // score() puts the day line second
}

/** Why a tie-band pick beats a higher net, in tieBreak's order: cap cost, snow, drive, registry order. */
export function tieLine(top: RankedResort, lead: RankedResort): string {
  const head = `${name(lead.resort)} scores ${num1(lead.net - top.net)} more, but within ${STRATEGY.tieEps}`;
  if (top.cls !== lead.cls) {
    return `${head} ${top.cls === 0 ? 'a day with no cap cost' : 'a day at or above its save-threshold'} wins`;
  }
  if (Math.abs(top.eff - lead.eff) > EPS) return `${head} more snow wins`;
  if (top.driveMin !== lead.driveMin) return `${head} the shorter drive wins`;
  return `${head} the first listed resort wins`;
}

export interface DvNudge {
  net: number; // Deer Valley's shadow net with the reservation held
  who: string; // the members lacking one
  line: string;
}

/** Deer Valley is out only for the reservation and would beat the pick by more than tieEps with it. */
export function dvNudge(ctx: Ctx, top: RankedResort, excluded: Scored['excluded']): DvNudge | null {
  if (ctx.mode === 'preview' || top.resort === 'deer-valley') return null;
  const dv = excluded.find((x) => x.resort === 'deer-valley');
  if (!dv || dv.codes.some((c) => c !== 'dv-reservation')) return null;
  const shadow = score(ctx, 'deer-valley');
  if (!(shadow.net - top.net > STRATEGY.tieEps)) return null;
  const lacking = lackingDvLift(ctx);
  const who = joinNames(lacking.map((m) => m.name));
  const res = lacking.length > 1 ? 'DV Ikon reservations' : 'a DV Ikon reservation';
  const snowIn = snow(shownIn(dv.fresh), ctx.units);
  return {
    net: shadow.net,
    who,
    line: `Deer Valley (${snowIn}) would score ${num1(shadow.net)} with ${res} for ${who}`,
  };
}

/** Face-level reasons of the pick: the tie line, each excluded resort with more snow, the DV nudge. */
export function explain(ctx: Ctx, top: RankedResort, scored: Scored, nudge: DvNudge | null): void {
  pickDayLine(ctx, top);
  const lead = scored.ranked[0];
  if (lead && lead !== top && lead.net - top.net >= 0.05) top.reasons.push(tieLine(top, lead));
  for (const x of scored.excluded) {
    if (x.resort === 'deer-valley' && nudge) top.reasons.push(nudge.line);
    else if (effOf(x.fresh) > top.eff + EPS) {
      top.reasons.push(`${name(x.resort)} (${snow(shownIn(x.fresh), ctx.units)}) is out: ${x.why[0]?.short ?? ''}`);
    }
  }
}
