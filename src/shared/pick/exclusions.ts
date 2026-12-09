// Exclusions (spec §10.2 step 4). An excluded resort is never scored and lists every matching reason, each with a
// structured code (the Deer Valley booking nudge reads codes, never the text) and a short form for the face-level
// "… is out:" line. Live roads and holds apply in 'today' only; bookings and opening are not checked in 'preview'.
import { LIFT_RESERVATION } from '../../../config/ikon.ts';
import { RESORTS } from '../../../config/resorts.ts';
import { STRATEGY } from '../../../config/strategy.ts';
import { group, remaining, skiersOnly } from '../caps.ts';
import { usable } from '../freshness.ts';
import { routeCorridors } from '../geo.ts';
import { soldOutInForce } from '../observe.ts';
import { inSpans } from '../parking.ts';
import { formatLocalDate, hm24 } from '../time.ts';
import type { ExcludeCode, ResortId, RoadStatus } from '../types.ts';
import { roadName } from './calendar.ts';
import { type Ctx, lackingDvLift } from './crew.ts';
import { clockAt, joinNames, zeroDaysLine } from './reasons.ts';

export interface Exclusion {
  code: ExcludeCode;
  text: string; // the full reason (the collapsed Excluded list)
  short: string; // the face-level form: 'Deer Valley (9″) is out: {short}'
}

const ex = (code: ExcludeCode, text: string, short = text): Exclusion => ({ code, text, short });

/** Lift counts from a usable resort row only: stale holds neither exclude nor charge. */
export function liveLifts(ctx: Ctx, r: ResortId): { open: number; hold: number } | null {
  const block = ctx.snap.resorts[r];
  return (block && usable(block.meta, ctx.nowMs) ? block.data?.lifts : null) ?? null;
}

/** The posted ETO as local 'HH:MM', or null when missing or not a clock time. */
export const etoHm = (road: RoadStatus): string | null => (road.eto ? hm24(road.eto) : null);

function roadExclusions(ctx: Ctx, r: ResortId): Exclusion[] {
  const out: Exclusion[] = [];
  for (const c of routeCorridors(ctx.baseLon, r)) {
    const road = ctx.snap.roads[c]?.data;
    if (!road) continue;
    if (road.state === 'interlodge' || road.state === 'uphill-restricted') {
      out.push(ex('road', `${roadName(c)}: ${road.state.replace('-', ' ')}`));
    } else if (road.state === 'closed') {
      const eto = etoHm(road);
      if (eto === null || eto > STRATEGY.eto.penBy) {
        out.push(ex('road', `${roadName(c)} closed, ETO ${eto ? clockAt(ctx.target, eto) : (road.eto ?? 'unknown')}`));
      }
    }
  }
  return out;
}

/** Deer Valley lists the target date as sold out (cancellations reopen spots): the watch's fresh read, else config. */
export const dvSoldOut = (ctx: Pick<Ctx, 'snap' | 'nowMs' | 'target'>): boolean =>
  inSpans(ctx.target, soldOutInForce(ctx.snap.dvSoldOut, ctx.nowMs).spans);

/** 'No DV Ikon reservation for Otakar – book at <url> (same-day if space; cancel by 11:00 AM)'. */
function dvExclusion(ctx: Ctx): Exclusion | null {
  const lacking = lackingDvLift(ctx);
  if (lacking.length === 0) return null;
  const dv = LIFT_RESERVATION['deer-valley'];
  const who = joinNames(lacking.map((m) => m.name));
  const space = dvSoldOut(ctx) ? 'sold out: cancellations only' : 'same-day if space';
  const text = `No DV Ikon reservation for ${who} – book at ${dv.book} (${space}; cancel by ${clockAt(ctx.target, dv.cancelBy)})`;
  return ex('dv-reservation', text, `no DV Ikon reservation for ${who}`);
}

export function exclusions(ctx: Ctx, r: ResortId): Exclusion[] {
  const out: Exclusion[] = [];
  const g = group(r);
  if (ctx.groups[g].remaining <= 0) {
    const left = (id: string) => remaining(ctx.days, id, g, { excludeDate: ctx.target });
    const zero = ctx.members.filter((m) => left(m.id) <= 0).map((m) => m.name);
    out.push(ex('zero-days', zeroDaysLine(zero, g)));
  }
  const boarders = skiersOnly(r) ? ctx.members.filter((m) => m.mode === 'board') : [];
  if (boarders.length) {
    const verb = boarders.length === 1 ? 'snowboards' : 'snowboard';
    out.push(
      ex('skiers-only', `${joinNames(boarders.map((m) => m.name))} ${verb} – ${RESORTS[r].name} is skiers-only`),
    );
  }
  if (ctx.mode !== 'preview' && ctx.snap.resorts[r]?.data?.operatingToday === false) {
    const open = RESORTS[r].projectedOpen;
    out.push(ex('not-open', `Not open yet (projected ${open ? formatLocalDate(open, 'md') : 'date TBA'})`));
  }
  if (r === 'deer-valley' && ctx.mode !== 'preview') {
    const dv = dvExclusion(ctx);
    if (dv) out.push(dv);
  }
  if (ctx.mode === 'today') {
    out.push(...roadExclusions(ctx, r));
    const lifts = liveLifts(ctx, r);
    const allHold = lifts !== null && lifts.open === 0 && lifts.hold > 0;
    if (allHold && ctx.hm >= STRATEGY.allHoldExcludeFrom) out.push(ex('all-hold', 'All lifts on hold'));
  }
  return out;
}
