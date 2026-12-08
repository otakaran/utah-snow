// Roads raw payload (what fetch() returns and the fixtures hold) and the small value readers the helpers share.
import type { RoadState } from '../../../shared/types.ts';
import type { KeyedEndpoint } from './udot-keyed.ts';

/**
 * Every field is the parsed JSON body as received, or null when that call failed or did not run this tick.
 * Keyless lists hold one entry per DataTables page; a keyed list holds its one api/v2 body. A keyed list that
 * failed holds its keyless fallback pages instead and names the reason in `fallback`.
 */
export interface RoadsRaw {
  keyed: boolean; // UDOT_API_KEY was set for this tick
  wp: Record<string, unknown>; // by CorridorDef.wpSite: the posts array
  conditions: unknown[] | null; // RoadConditions pages | [api roadconditions]
  passes: unknown[] | null; // MountainPasses page | [api mountainpasses]
  signs: unknown[] | null; // MessageSigns search + full pages | [api messagesigns]
  traffic: unknown[] | null; // traffic list pages (searches keyless, unfiltered as a keyed fallback); null = none
  events?: unknown; // api event body (keyed)
  fallback?: Partial<Record<KeyedEndpoint, string>>; // keyed lists that fell back to keyless -> why ('400', 'empty')
  snowbird: { roads: unknown; parking: unknown; alerts: unknown };
  brighton: unknown; // reportpal-roads array
  errors: Record<string, string>; // call label -> error text, key= redacted
}

/** One crossChecks entry. `state` is what that input implies; 'unknown' = no opinion (recorded only). */
export interface Signal {
  source: string;
  raw: string;
  state: RoadState;
}

/** UDOT fields arrive as string or number: either as text ('' otherwise). Unlike shared/json.ts `str`, never null. */
export const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' ? String(v) : '');

/** Severity order used by overlays and escalation (higher wins). */
const RANK: Record<RoadState, number> = {
  unknown: -1,
  open: 0,
  delays: 1,
  traction: 2,
  'closure-scheduled': 3,
  'uphill-restricted': 4,
  closed: 5,
  interlodge: 6,
};
export const worse = (a: RoadState, b: RoadState): boolean => RANK[a] > RANK[b];
