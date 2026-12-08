// Roads parse (spec §5.6): normalize the WP feeds and the UDOT lists once, then assemble the four corridor rows.
// Gates (§5.2): a WP body must be a JSON array, a List page needs recordsTotal > 0, a keyed body a non-empty array.
// A failed piece falls back to the previous row's piece; the job fails only when no WP feed and no UDOT list passed.
// Keyless without any List page (UDOT answers 403 to Worker egress) the rows come from the WP feeds and say so.
import { CORRIDORS, SIGN_NAMES } from '../../../../config/roads.ts';
import { obj } from '../../../shared/json.ts';
import { isoToMs } from '../../../shared/time.ts';
import type { Corridor, RoadStatus } from '../../../shared/types.ts';
import { type Output, type ParseCtx, ValidationError } from '../types.ts';
import { assembleCorridor } from './assemble.ts';
import { classifyFeed, type PostFacts } from './classify.ts';
import { resortSignals } from './cross.ts';
import { UDOT_ROW, udotState } from './mode.ts';
import { type RoadsRaw, type Signal, str } from './raw.ts';
import { type CorridorSigns, carrySigns } from './sign-carry.ts';
import { type SignRow, signSignal, signView } from './signs.ts';
import { trafficCarry, trafficFor } from './traffic.ts';
import { eventKeyed, isKeyedList, keyedRows, missingSigns, passKeyed, segmentKeyed, signKeyed } from './udot-keyed.ts';
import {
  asPage,
  type ListPage,
  listRows,
  type PassRow,
  passRow,
  type Segment,
  segmentRow,
  signRow,
  type TrafficEvent,
  trafficRow,
} from './udot-list.ts';

export const CORRIDOR_IDS = Object.keys(CORRIDORS) as Corridor[];
export const rowId = (c: Corridor): string => `roads:${c}`;

interface Udot {
  segments: Map<string, Segment> | null;
  passes: PassRow[] | null;
  signs: Map<string, SignRow> | null; // by alias (the configured id)
  signsFull: boolean; // a keyed body, or keyless unfiltered pages holding every sign: a missing sign is gone
  events: TrafficEvent[] | null; // null = no traffic data this tick
}

// UDOT lists are statewide (a full sign pull is ~220 rows): keep only the rows the corridors read, before any
// per-row work (timestamps cost the most). Same keys as the fixture trim in scripts/refresh-fixtures/trim.ts.
const DEFS = Object.values(CORRIDORS);
const ROADWAYS = new Set<string>(DEFS.flatMap((d) => d.roadways));
// Passes keep every key corridorPass() matches on: name, DT_RowId and mountainPassId (apiId).
const PASSES = new Set<string>(
  DEFS.flatMap((d) => d.passes.flatMap((p) => [p.name, String(p.rowId), String(p.apiId)])),
);
const SIGNS = new Set<string>(DEFS.flatMap((d) => [...d.signs.travel, ...d.signs.advisory]));
// UDOT re-issues sign ids (all of them after Nov 5 2026) but keeps the names: a row matches its alias by name first.
const NAME_TO_ALIAS = new Map<string, string>(Object.entries(SIGN_NAMES).map(([id, name]) => [name, id]));

/** Of two rows with one name (a stale blank twin beside the live sign): the newer `at`, on a tie the one with a page. */
function better(a: SignRow, b: SignRow | undefined): boolean {
  if (!b) return true;
  const [ma, mb] = [isoToMs(a.at) ?? Number.NEGATIVE_INFINITY, isoToMs(b.at) ?? Number.NEGATIVE_INFINITY];
  return ma !== mb ? ma > mb : a.pages.length > b.pages.length;
}

/** Sign rows by alias: a configured name wins; a configured id counts only for an alias no name claimed. */
function aliasSigns(rows: SignRow[]): Map<string, SignRow> {
  const out = new Map<string, SignRow>();
  const byId: SignRow[] = [];
  for (const r of rows) {
    const alias = NAME_TO_ALIAS.get(r.name);
    if (alias && better(r, out.get(alias))) out.set(alias, { ...r, id: alias });
    else if (!alias && SIGNS.has(r.id)) byId.push(r);
  }
  for (const r of byId) if (!out.has(r.id)) out.set(r.id, r);
  return out;
}

/** Keyless: the unfiltered MessageSigns pages (recordsFiltered === recordsTotal) hold at least recordsTotal rows. */
function signsComplete(pages: unknown[] | null): boolean {
  const full = (pages ?? [])
    .map(asPage)
    .filter((p): p is ListPage => p !== null && p.recordsFiltered === p.recordsTotal);
  const ids = new Set(full.flatMap((p) => p.data.map((o) => str(obj(o)?.DT_RowId))));
  return full.length > 0 && ids.size >= (full[0]?.recordsTotal ?? Number.POSITIVE_INFINITY);
}

// Each list is keyed or keyless by its own shape: a keyed list that failed holds its keyless fallback pages.
function readUdot(raw: RoadsRaw): Udot {
  const seg = isKeyedList(raw.conditions)
    ? keyedRows(raw.conditions?.[0])
        ?.filter((o) => ROADWAYS.has(str(o.RoadwayName)))
        .map(segmentKeyed)
    : listRows(raw.conditions)
        ?.filter((o) => ROADWAYS.has(str(o.roadway)))
        .map(segmentRow);
  const passes = isKeyedList(raw.passes)
    ? keyedRows(raw.passes?.[0])
        ?.filter((o) => PASSES.has(str(o.Name)) || PASSES.has(str(o.Id)) || PASSES.has(str(o.MountainPassId)))
        .map(passKeyed)
    : listRows(raw.passes)
        ?.filter((o) => PASSES.has(str(o.name)) || PASSES.has(str(o.DT_RowId)) || PASSES.has(str(o.mountainPassId)))
        .map(passRow);
  const keyedSigns = isKeyedList(raw.signs);
  const signs = keyedSigns
    ? keyedRows(raw.signs?.[0])
        ?.filter((o) => NAME_TO_ALIAS.has(str(o.Name)))
        .map(signKeyed)
    : listRows(raw.signs)
        ?.filter((o) => SIGNS.has(str(o.DT_RowId)) || NAME_TO_ALIAS.has(str(o.name)))
        .map(signRow);
  const searched = raw.traffic === null ? null : listRows(raw.traffic);
  const keyedEvents = keyedRows(raw.events)?.map(eventKeyed) ?? null;
  const events =
    searched === null && keyedEvents === null
      ? null
      : [...new Map([...(searched?.map(trafficRow) ?? []), ...(keyedEvents ?? [])].map((e) => [e.id, e])).values()];
  return {
    segments: seg ? new Map(seg.map((s) => [s.name, s])) : null,
    passes: passes ?? null,
    signs: signs ? aliasSigns(signs) : null,
    signsFull: keyedSigns ? missingSigns(raw.signs) === 0 : signsComplete(raw.signs), // a partial keyed list carries
    events,
  };
}

/** No List page or keyed list passed (refused or down): one crossChecks note per row; it never changes state. */
function listAbsence(raw: RoadsRaw, u: Udot): Signal[] {
  if (u.segments !== null || u.passes !== null) return [];
  const err = raw.errors?.['list:MountainPasses'] ?? '';
  const why = /HTTP \d{3}|BlockedError/.exec(err)?.[0] ?? 'no page passed the gate';
  return [{ source: 'UDOT list', raw: `unavailable (${why}); WP posts only`, state: 'unknown' }];
}

function prevRow(ctx: ParseCtx, c: Corridor): RoadStatus | null {
  const p = obj(ctx.prev[rowId(c)]);
  return p && typeof p.state === 'string' && Array.isArray(p.signs) ? (p as unknown as RoadStatus) : null;
}

function corridorPass(c: Corridor, u: Udot, prev: RoadStatus | null): RoadStatus['pass'] {
  if (!u.passes) return prev?.pass ?? null;
  const want = CORRIDORS[c].passes[0];
  const hit = u.passes.find((p) => p.name === want.name || p.rowId === want.rowId || p.apiId === want.apiId);
  return hit?.view ?? null;
}

function corridorSigns(c: Corridor, u: Udot, prev: RoadStatus | null, now: number): CorridorSigns {
  const def = CORRIDORS[c].signs;
  // A keyed body and a complete keyless pull (slots 0/4/8) are authoritative: a sign missing there is gone. The
  // three keyless searches miss 9 of the 17 signs, so those ticks carry the previous row's views (sign-carry.ts).
  const fresh = (id: string) => {
    const row = u.signs?.get(id);
    return row ? signView(row, c) : undefined;
  };
  return carrySigns([...def.travel, ...def.advisory], fresh, u.signs !== null && u.signsFull, prev, now);
}

export function parseRoads(raw: RoadsRaw, ctx: ParseCtx): Output {
  if (!obj(raw) || !obj(raw.wp)) throw new ValidationError('roads: raw payload is not an object');
  const feeds = new Map<string, PostFacts[] | null>();
  for (const c of CORRIDOR_IDS) {
    const site = CORRIDORS[c].wpSite;
    if (!feeds.has(site)) feeds.set(site, classifyFeed(raw.wp[site], site));
  }
  const u = readUdot(raw);
  if ([...feeds.values()].every((f) => f === null) && u.segments === null && u.passes === null) {
    const errs = Object.entries(raw.errors ?? {}).map(([k, v]) => `${k}: ${v}`);
    throw new ValidationError(
      `roads: no WP feed and no UDOT list passed the gate${errs.length ? ` (${errs.join('; ')})` : ''}`.slice(0, 400),
    );
  }
  const rows: Record<string, RoadStatus> = {};
  const absent = listAbsence(raw, u);
  for (const c of CORRIDOR_IDS) {
    const def = CORRIDORS[c];
    const prev = prevRow(ctx, c);
    const feed = feeds.get(def.wpSite) ?? null;
    const { signs, seenAt, note } = corridorSigns(c, u, prev, ctx.now);
    const traffic = u.events ? trafficFor(c, u.events, ctx.now) : trafficCarry(prev, ctx.now);
    const signals: Signal[] = [
      ...absent,
      ...traffic.signals,
      ...signs.map((s) => signSignal(s, c)).filter((s): s is Signal => s !== null),
      ...(note ? [note] : []),
      ...resortSignals(c, raw, ctx.prev, ctx.now),
    ];
    const segments = u.segments
      ? def.roadways.flatMap((r) => {
          const s = u.segments?.get(r);
          return s ? [s] : [];
        })
      : (prev?.segments ?? []);
    const row = assembleCorridor({
      corridor: c,
      now: ctx.now,
      posts: feed ? feed.filter((p) => p.corridors.includes(c)) : null,
      wpError: raw.errors?.[`wp:${def.wpSite.replace(/^https?:\/\//, '')}`] ?? null,
      segments,
      signs,
      pass: corridorPass(c, u, prev),
      signals,
      advisories: traffic.advisories,
      prev,
    });
    rows[rowId(c)] = { ...row, signsSeenAt: seenAt };
  }
  return { rows: { ...rows, [UDOT_ROW]: udotState(raw, rows) } };
}
