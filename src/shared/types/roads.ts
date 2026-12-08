// Road shapes (spec §5.1). Imported through src/shared/types.ts, never directly.
import type { ResortId } from './resort.ts';

export type Corridor = 'lcc' | 'bcc' | 'parleys' | 'snowbasin';
export type RoadState =
  | 'open'
  | 'traction'
  | 'delays'
  | 'closure-scheduled'
  | 'uphill-restricted'
  | 'closed'
  | 'interlodge'
  | 'unknown';

export interface RoadStatus {
  corridor: Corridor;
  state: RoadState;
  tractionLaw: boolean | null;
  eto: string | null;
  closesAt: string | null;
  reason: 'avalanche' | 'crash' | 'weather' | 'construction' | null;
  headline: string;
  latestPost: {
    id: number;
    at: string; // date_gmt: first publication
    editedAt?: string; // modified_gmt when edited later (UDOT re-uses posts); display only, absent in older rows
    text: string;
    link: string;
    site: string;
    state: RoadState | null; // null = info only
  } | null;
  guardsman: string | null; // BCC only: latest Guardsman-only text, display only
  advisories: { id: string; text: string; link: string | null; until: string }[]; // standing; never change state
  segments: { name: string; roadCondition: string; weatherCondition: string; restriction: string; at: string | null }[];
  signs: {
    id: string;
    name: string;
    lines: string[];
    travel: { dest: string; min: number }[];
    advisory: string | null;
    at: string | null;
  }[];
  pass: {
    name: string;
    airF: number | null;
    windMph: number | null;
    gustMph: number | null;
    surfaceF: number | null;
    surface: string | null;
    visMi: number | null;
  } | null;
  parkingFull: ResortId[];
  crossChecks: { source: string; raw: string; state: RoadState }[];
  // ISO: when a keyed body or a complete keyless pull last observed every sign. Carried sign views older than
  // 60 min lose their minutes and text (roads/sign-carry.ts). Absent in rows written before 2026-12-08.
  signsSeenAt?: string | null;
}

/**
 * source_state 'udot:roads' (written by the roads job, read by /api/health): how the run read UDOT and the newest
 * `at` among the configured travel-time signs (the freshness canary).
 */
export interface UdotRoadsState {
  mode: 'keyed' | 'keyless' | 'keyed-fallback'; // keyed-fallback: a keyed list failed and came from the keyless List
  reason: string | null; // keyed-fallback only: 'messagesigns 429', 'all 400' (bad key)
  signsAt: string | null; // ISO
  signsSeenAt?: string | null; // ISO: the last complete sign pull (RoadStatus.signsSeenAt); absent in older rows
  signsMissing?: number | null; // configured sign names a keyed sign list lacked (null = keyless); absent in older rows
}
