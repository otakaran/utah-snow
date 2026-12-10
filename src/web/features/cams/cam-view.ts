// What a cam tile shows (spec §4.3, §7 /api/cams, §8.3): which cam's still (fallback chains), its URL, the live
// source a tap opens, the status word and the caption age. Inputs are a CamDef plus its /api/cams state, which may
// be missing (still loading or failed): everything then comes from config/cams alone.
import { CAM_BY_ID } from '../../../../config/cams/index.ts';
import { RESORTS } from '../../../../config/resorts.ts';
import { freshAtCheck } from '../../../shared/cam-fresh.ts';
import { expandCamUrl, hasTimeBucket, hlsOrigin } from '../../../shared/cam-url.ts';
import { isoToMs } from '../../../shared/time.ts';
import type { CamDef } from '../../../shared/types.ts';
import type { CamApiState } from '../../data/cams.ts';
import { ageText } from '../../lib/format.ts';
import { KINDS, ytVideoId } from './kinds/index.ts';

export type Variant = 'card' | 'detail' | 'wall';
export type LiveSource =
  | { type: 'hls'; url: string }
  | { type: 'youtube'; videoId: string }
  | { type: 'iframe'; url: string };
export type TileStatus = 'live' | 'ok' | 'stale' | 'offline' | 'unknown' | 'off';
type States = ReadonlyMap<string, CamApiState>;

export { CAM_BY_ID };

const DOWN: ReadonlySet<CamApiState['status']> = new Set(['stale', 'offline', 'seasonal-off']);
/** Caption words where a picture has no age to print (lower case, like '5 min ago'). */
export const NO_AGE = {
  loading: 'loading…',
  unknown: 'age unknown', // an offline cam's frozen frame: the provider never said when it was taken
  offline: 'offline, no picture',
  stream: 'live stream only', // a live YouTube cam behind a static poster: no still to date
  none: 'no picture yet',
  failed: 'picture did not load',
} as const;

/** The state says this cam has no usable picture or stream right now. */
export const isDown = (state: CamApiState | undefined): boolean =>
  state !== undefined && (DOWN.has(state.status) || state.online === false);

/**
 * The still template for a variant: the API's when it is still a template (it knows maxres vs hq), else config's.
 * Null when the API sent '' for a YouTube thumbnail: the Worker knows there is no usable one (an offline stream, a
 * static custom image), and config's template would only rebuild the same URL from the video ID.
 */
function stillTemplate(def: CamDef, state: CamApiState | undefined, variant: Variant): string | null {
  const api = state?.still?.[variant];
  if (api && hasTimeBucket(api)) return api;
  return api === '' && def.still[variant].includes('{id}') ? null : def.still[variant];
}

/** The still URL at nowMs, or null when there is no picture (the Worker said so, or a YouTube cam has no known ID). */
export function stillUrl(def: CamDef, state: CamApiState | undefined, variant: Variant, nowMs: number): string | null {
  const template = stillTemplate(def, state, variant);
  return template === null ? null : expandCamUrl(template, nowMs, KINDS[def.kind].vars(def, state));
}

/**
 * The cam whose still a tile shows: itself, or the first healthy cam of its `fallback` chain. When every cam of the
 * chain is down, the first one that still has a picture (shown as stale beats an empty tile).
 */
export function shownCam(def: CamDef, states: States, nowMs: number): CamDef {
  const chain = [def, ...(def.fallback ?? []).flatMap((id) => CAM_BY_ID.get(id) ?? [])];
  const pictured = chain.filter((cam) => stillUrl(cam, states.get(cam.id), 'card', nowMs) !== null);
  return pictured.find((cam) => !isDown(states.get(cam.id))) ?? pictured[0] ?? def;
}

/** The tile's picture comes from a cam that is offline, even after its fallback chain (its Offline plate over a
 * frozen still): the wall leaves such tiles out while other cams can fill the cell. DV's live slot showing its
 * healthy -still twin is not. */
export function pictureDown(def: CamDef, states: States, nowMs: number): boolean {
  const s = states.get(shownCam(def, states, nowMs).id);
  return s?.status === 'offline' || s?.online === false;
}

/** The URL a tile of `def` requests at nowMs (its shownCam's still), or null: what the wall preloads. */
export function tileStillUrl(def: CamDef, states: States, variant: Variant, nowMs: number): string | null {
  const shown = shownCam(def, states, nowMs);
  return stillUrl(shown, states.get(shown.id), variant, nowMs);
}

/** What a tap on the cam opens, or null (still-only kind, offline, or no known stream). */
export function liveSource(def: CamDef, state: CamApiState | undefined): LiveSource | null {
  const player = KINDS[def.kind].player;
  if (!player || !def.live || isDown(state)) return null;
  if (state && state.live === null) return null; // the Worker knows there is no stream right now
  if (player === 'youtube') {
    const videoId = ytVideoId(def.id, state);
    return videoId ? { type: 'youtube', videoId } : null;
  }
  const apiUrl = state?.live && 'url' in state.live ? state.live.url : null;
  const url = apiUrl ?? (def.live.url ? expandCamUrl(def.live.url, 0, KINDS[def.kind].vars(def, state)) : null);
  if (!url?.startsWith('https://')) return null;
  if (player === 'iframe') return { type: 'iframe', url };
  return hlsOrigin(url) ? { type: 'hls', url } : null; // HDRelay hosts only (§6.2)
}

/**
 * Tiles hidden outright: UDOT cams on their offline placeholder, offlineGated UDOT cams until /api/cams reports them
 * online (§8.7.6), hiddenUntilFresh cams until /api/cams calls them fresh, seasonal YouTube slots with no stream.
 */
export function camHidden(def: CamDef, state: CamApiState | undefined): boolean {
  if (def.hiddenUntilFresh) return !(state?.status === 'ok' || state?.status === 'live');
  if (def.offlineGated) return state?.online !== true;
  if (state?.status === 'seasonal-off') return true;
  return (def.kind === 'udot' || def.kind === 'udot_vms') && state?.online === false;
}

/**
 * The tiles a gallery shows, in list order: no hidden cams (camHidden), no `detailOnly` cams outside the detail
 * variant, `alternate` road cams only while another cam of their corridor in the list is hidden, and no tile whose
 * still falls back to a cam that has its own tile (DV's live stake slot showing its -still twin).
 */
export function visibleCams(list: readonly CamDef[], states: States, variant: Variant, nowMs: number): CamDef[] {
  const hidden = new Set(list.filter((d) => camHidden(d, states.get(d.id))).map((d) => d.id));
  const kept = list.filter((d) => {
    if (hidden.has(d.id) || (d.detailOnly && variant !== 'detail')) return false;
    if (!d.alternate) return true;
    return list.some((o) => o !== d && !o.alternate && o.corridor === d.corridor && hidden.has(o.id));
  });
  const ids = new Set(kept.map((d) => d.id));
  return kept.filter((d) => {
    const shown = shownCam(d, states, nowMs).id;
    return shown === d.id || !ids.has(shown);
  });
}

/**
 * A gallery in display order: the lead (2x2) first when it has a picture, the tiles with a picture, then those
 * without one ("No preview"), so no gallery leads with an empty tile while another has a picture (Brighton's page
 * led with its parking-lot YouTube slot). A lead without a picture hands the lead to the first pictured tile.
 */
export function galleryOrder(
  shown: readonly CamDef[],
  lead: CamDef | null,
  pictured: (d: CamDef) => boolean,
): { ordered: CamDef[]; lead: CamDef | null } {
  const withPic = shown.filter(pictured);
  const top = !lead || pictured(lead) ? lead : (withPic[0] ?? lead);
  const rest = [...withPic, ...shown.filter((d) => !pictured(d))].filter((d) => d !== top);
  return { ordered: top ? [top, ...rest] : rest, lead: top };
}

/** A gallery's lead (2x2) tile: its first shown stake, else the cam `heroId` (the resort's hero); null if neither. */
export const leadCam = (shown: readonly CamDef[], heroId: string): CamDef | null =>
  shown.find((d) => d.isStake) ?? shown.find((d) => d.id === heroId) ?? null;

/** The status word for the chip; 'ok' shows no chip. A failed refresh turns ok into stale. */
export function tileStatus(state: CamApiState | undefined, failed: boolean): TileStatus | null {
  if (!state) return failed ? 'stale' : null;
  if (state.online === false || state.status === 'offline') return 'offline';
  if (state.status === 'seasonal-off') return 'off';
  if (state.status === 'stale' || failed) return 'stale';
  return state.status;
}

/**
 * Caption age. A cam that passed its last probe shows what the browser holds: an upper bound from the load time
 * plus the provider's cadence (its `asOf` is up to an hour old by the next probe while the picture reloads every
 * few minutes). Any other known `asOf` shows as is: an archive's newest frame, a stale cam, a Roundshot at night.
 * Before the first picture it is 'loading…', and says so once that first request has failed (UDOT's sign GIFs
 * answered 502 on 2026-11-17 and their tiles said "loading…" for as long as the page stayed open). Where there is
 * no age, the words say why (NO_AGE), never a bare dash.
 */
export function ageLabel(
  def: CamDef,
  state: CamApiState | undefined,
  url: string | null,
  loadedAt: number | null,
  nowMs: number,
  failed = false,
): string {
  const asOf = isoToMs(state?.asOf);
  const passed = (state?.status === 'ok' || state?.status === 'live') && freshAtCheck(state.asOf, state.checkedAt);
  if (asOf !== null && !passed) return ageText((nowMs - asOf) / 60_000);
  // An offline cam with no known asOf: the picture the browser just loaded can be hours old (HDRelay's /snapshot
  // keeps the last frame), so its load time would say "just now".
  const pictured = stillUrl(def, state, 'card', nowMs) !== null;
  const offline = state?.online === false || state?.status === 'offline';
  if (asOf === null && offline) return pictured ? NO_AGE.unknown : NO_AGE.offline;
  if (!pictured) return state?.status === 'live' ? NO_AGE.stream : NO_AGE.none;
  if (loadedAt === null) return failed ? NO_AGE.failed : NO_AGE.loading; // a failed first picture has no age to wait for
  const cadence = KINDS[def.kind].cadenceMin(def, url ?? '');
  const min = (nowMs - loadedAt) / 60_000 + cadence;
  return cadence > 0 ? `≤ ${ageText(Math.max(1, min))}` : ageText(min);
}

/** Data saver's stake-row refresh (s): Alta's stake is a 458 KB still with no smaller size, so only its cadence saves. */
export const SAVER_STAKE_S = 600;

/**
 * Seconds between a stake-row tile's refreshes: the cam's own refreshS, at least every 10 min in data saver (a
 * 15-min Ski Utah still keeps its slower cadence).
 */
export const stakeEveryS = (def: CamDef, saver: boolean): number =>
  saver ? Math.max(def.refreshS, SAVER_STAKE_S) : def.refreshS;

/** 'Alta' for resort cams, null for road cams (their names already say where they are). */
export const resortName = (def: CamDef): string | null => (def.resort ? RESORTS[def.resort].name : null);
