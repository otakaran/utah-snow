// Keyed UDOT developer API (spec §5.4, Appendix B udot-api): api/v2/get/{endpoint}?key=…&format=json, 10 calls per
// 60 s per key. Schema as captured with the real key on 2026-12-08 (fixtures/roads/20261208-keyed.json): every
// endpoint answers a JSON array, stamps are unix seconds (UTC), pass readings are strings ('' = no reading). A bad
// key answers HTTP 400 '<Error><Message>Invalid Key</Message></Error>' (XML), which fetch.ts turns into a fallback.
// Signs: Messages[] holds one entry per page, lines split by '\n', a travel time after a '\t'; a blank sign is
// ['NO_MESSAGE']. Rows match their alias by Name in parse.ts (the 'ADX--' Ids are never configured).
import { CORRIDORS, type MountainPass, SIGN_NAMES } from '../../../../config/roads.ts';
import { num, range, text } from '../../../shared/num.ts';
import { isoUtc } from '../../../shared/time.ts';
import { str } from './raw.ts';
import type { SignRow } from './signs.ts';
import { eventRoute, type PassRow, type Segment, type TrafficEvent } from './udot-list.ts';

const API = 'https://www.udottraffic.utah.gov/api/v2/get';
export const KEYED_ENDPOINTS = ['roadconditions', 'mountainpasses', 'messagesigns', 'event'] as const;
export type KeyedEndpoint = (typeof KEYED_ENDPOINTS)[number];
export const keyedUrl = (ep: KeyedEndpoint, key: string): string =>
  `${API}/${ep}?key=${encodeURIComponent(key)}&format=json`;

/** Rows of a keyed body (a non-empty JSON array of objects), else null: the gate that triggers the fallback. */
export function keyedRows(body: unknown): Record<string, unknown>[] | null {
  if (!Array.isArray(body)) return null;
  const rows = body.filter((o): o is Record<string, unknown> => !!o && typeof o === 'object' && !Array.isArray(o));
  return rows.length ? rows : null;
}

const DEFS = Object.values(CORRIDORS);
const ROADWAYS: readonly string[] = DEFS.flatMap((d) => d.roadways);
const PASSES: readonly MountainPass[] = DEFS.flatMap((d): readonly MountainPass[] => d.passes);
const SIGN_NAME_LIST: readonly string[] = Object.values(SIGN_NAMES);

/**
 * A valid keyed body that lacks a configured roadway or pass is partial (a truncated or filtered answer): fetch.ts
 * falls back to the keyless list for it. Signs are judged in parse (missingSigns), events never.
 */
export function keyedCovers(ep: KeyedEndpoint, rows: Record<string, unknown>[]): boolean {
  if (ep === 'roadconditions') {
    const have = new Set(rows.map((o) => str(o.RoadwayName)));
    return ROADWAYS.every((r) => have.has(r));
  }
  if (ep === 'mountainpasses') {
    return PASSES.every((p) =>
      rows.some((o) => str(o.Name) === p.name || num(o.Id) === p.rowId || num(o.MountainPassId) === p.apiId),
    );
  }
  return true;
}

/** Configured sign names a keyed sign body lacks (0 = complete), or null when the list is not keyed. */
export function missingSigns(pages: unknown[] | null | undefined): number | null {
  if (!isKeyedList(pages)) return null;
  const have = new Set((keyedRows(pages?.[0]) ?? []).map((o) => str(o.Name)));
  return SIGN_NAME_LIST.filter((n) => !have.has(n)).length;
}

/** A raw list field holds the keyed body as its one entry (an array); keyless fields hold DataTables pages. */
export const isKeyedList = (pages: unknown[] | null | undefined): boolean => Array.isArray(pages?.[0]);

/** Unix seconds -> ISO. */
function unixIso(v: unknown): string | null {
  const n = num(v);
  return n === null || n <= 0 ? null : isoUtc(n * 1000);
}
const unixMs = (v: unknown): number | null => {
  const n = num(v);
  return n === null || n <= 0 ? null : n * 1000;
};

export const segmentKeyed = (o: Record<string, unknown>): Segment => ({
  name: str(o.RoadwayName),
  roadCondition: str(o.RoadCondition),
  weatherCondition: str(o.WeatherCondition),
  restriction: str(o.Restriction),
  at: unixIso(o.LastUpdated),
});

/** `Id` is the keyless DT_RowId (13 = SR-210 Little Cottonwood Canyon); `MountainPassId` is a string. */
export function passKeyed(o: Record<string, unknown>): PassRow {
  const name = str(o.Name);
  return {
    name,
    rowId: num(o.Id),
    apiId: num(o.MountainPassId),
    view: {
      name,
      airF: range(num(o.AirTemperature), -60, 130),
      windMph: range(num(o.WindSpeed), 0, 200),
      gustMph: range(num(o.WindGust), 0, 250),
      surfaceF: range(num(o.SurfaceTemp), -60, 170),
      surface: str(o.SurfaceStatus).trim() || null,
      visMi: range(num(o.Visibility), 0, 100),
    },
  };
}

/** One Messages[] entry -> the keyless page markup signs.ts reads ('\n' -> <br/>); a blank sign has no page. */
export function keyedPage(entry: string): string[] {
  const page = entry.trim();
  return !page || page === 'NO_MESSAGE' ? [] : [page.replace(/\r?\n/g, '<br/>')];
}

export function signKeyed(o: Record<string, unknown>): SignRow {
  const msgs = Array.isArray(o.Messages) ? o.Messages.map(str) : [];
  return { id: str(o.Id), name: str(o.Name), pages: msgs.flatMap(keyedPage), at: unixIso(o.LastUpdated) };
}

// EventType -> the keyless list's layerName (only 'Construction' changes how traffic.ts treats an event).
const LAYER: Record<string, string> = { roadwork: 'Construction', accidentsAndIncidents: 'Incidents' };

/** Same id, route and text as the keyless traffic row of the same event, so the two dedupe and read alike. */
export function eventKeyed(o: Record<string, unknown>): TrafficEvent {
  const type = str(o.EventType);
  const where = str(o.Location);
  return {
    id: `udot-event:${str(o.ID)}`,
    route: eventRoute(str(o.RoadwayName), where, str(o.Description)),
    layer: LAYER[type] ?? type,
    full: o.IsFullClosure === true,
    startMs: unixMs(o.StartDate),
    endMs: unixMs(o.PlannedEndDate),
    text: text(`${where ? `${where}: ` : ''}${str(o.Description)}`, 300) ?? '',
  };
}
