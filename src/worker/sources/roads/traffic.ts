// UDOT traffic events -> corridor signals and advisories (spec §5.6 escalation). Pure.
// Active full closures outside the Construction layer close the corridor; Construction full closures become
// advisories. Interstates are scoped to the corridor by location words, since I-80/I-84 events are statewide.
// Seasonal-pass events never change state: Guardsman Pass (SR-190's winter gate) is recorded only and gives BCC its
// note; Empire Pass / Marsac (SR-224 MP 2-5, over the ridge from Deer Valley) is recorded only on Parleys.
// Other started incidents: a traction-device requirement is 'traction', the rest 'delays'.
import { GUARDSMAN_MP } from '../../../../config/roads.ts';
import { HOUR, isoToMs, isoUtc } from '../../../shared/time.ts';
import type { Corridor, RoadStatus } from '../../../shared/types.ts';
import { REQUIRED_RE, TRACTION_RE } from './classify.ts';
import { corridorPart, passOnly } from './pass.ts';
import type { Signal } from './raw.ts';
import type { TrafficEvent } from './udot-list.ts';

export type Advisory = RoadStatus['advisories'][number];
export const EVENT_SOURCE = 'UDOT event';
export const GUARDSMAN_SOURCE = 'UDOT event (Guardsman Pass)';
export const EMPIRE_SOURCE = 'UDOT event (Empire Pass)';
const CARRIED = new Set([EVENT_SOURCE, GUARDSMAN_SOURCE, EMPIRE_SOURCE]);
const EVENT_ID = 'udot-event:';
const UPCOMING_MS = 72 * HOUR; // construction closures starting this soon are shown too
const MP_RE = /\b(?:MP|MILE ?POSTS?)\s*(\d+(?:\.\d+)?)/gi;

const SCOPE: Record<Corridor, readonly { route: string; near?: RegExp }[]> = {
  lcc: [{ route: 'SR-210' }],
  bcc: [{ route: 'SR-190' }],
  parleys: [
    { route: 'I-80', near: /PARLEY|LAMBS|MOUNTAIN DELL|JEREMY|KIMBALL|SUMMIT PARK|EAST CANYON|QUARRY/i },
    { route: 'SR-224' },
  ],
  snowbasin: [
    { route: 'I-84', near: /WEBER|MOUNTAIN GREEN|UINTAH|MORGAN|PEACEFUL VALLEY|STODDARD/i },
    { route: 'SR-167' },
    { route: 'SR-226' },
  ],
};

const inScope = (c: Corridor, e: TrafficEvent): boolean =>
  SCOPE[c].some((s) => s.route === e.route && (!s.near || s.near.test(e.text)));

/**
 * The seasonal pass an event is on, as its signal source, or null. On SR-190 the lowest stated milepost decides (a
 * closure from MP 12 still blocks Brighton); otherwise the words: a pass and no corridor road (pass.ts).
 */
function seasonalPass(e: TrafficEvent): string | null {
  const mps = e.route === 'SR-190' ? [...e.text.matchAll(MP_RE)].map((m) => Number(m[1])) : [];
  const upper = e.text.toUpperCase();
  const hit = mps.length ? Math.min(...mps) >= GUARDSMAN_MP : passOnly(upper);
  if (!hit) return null;
  return e.route === 'SR-190' || /\bGUARDSMAN\b/.test(upper) ? GUARDSMAN_SOURCE : EMPIRE_SOURCE;
}

const incidentState = (e: TrafficEvent): Signal['state'] => {
  const upper = corridorPart(e.text).toUpperCase();
  return e.full ? 'closed' : TRACTION_RE.test(upper) && REQUIRED_RE.test(upper) ? 'traction' : 'delays';
};

/** Events of this tick for one corridor. Non-full active incidents are 'traction' or 'delays'. */
export function trafficFor(
  c: Corridor,
  events: TrafficEvent[],
  now: number,
): { signals: Signal[]; advisories: Advisory[] } {
  const signals: Signal[] = [];
  const advisories: Advisory[] = [];
  for (const e of events) {
    if (!inScope(c, e)) continue;
    const started = (e.startMs ?? Number.NEGATIVE_INFINITY) <= now;
    const ended = (e.endMs ?? Number.POSITIVE_INFINITY) < now;
    if (ended) continue;
    const pass = seasonalPass(e);
    if (pass) {
      if (started) signals.push({ source: pass, raw: e.text, state: 'unknown' });
    } else if (e.layer === 'Construction') {
      if (e.full && (started || (e.startMs ?? 0) - now <= UPCOMING_MS)) {
        advisories.push({ id: e.id, text: e.text, link: null, until: isoUtc(e.endMs ?? now + 24 * HOUR) });
      }
    } else if (started) {
      signals.push({ source: EVENT_SOURCE, raw: e.text || `${e.route}`, state: incidentState(e) });
    }
  }
  return { signals, advisories };
}

/** Ticks without traffic searches keep the previous row's event signals and unexpired event advisories. */
export function trafficCarry(prev: RoadStatus | null, now: number): { signals: Signal[]; advisories: Advisory[] } {
  if (!prev) return { signals: [], advisories: [] };
  return {
    signals: (prev.crossChecks ?? []).filter((x) => CARRIED.has(x.source)),
    advisories: (prev.advisories ?? []).filter((a) => a.id.startsWith(EVENT_ID) && (isoToMs(a.until) ?? 0) > now),
  };
}
