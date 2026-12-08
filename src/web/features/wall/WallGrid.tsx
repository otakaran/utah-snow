// The wall's 3x3 cam grid (spec §8.4). Day: row 1 pinned (Alta Collins archive frame, Snowbird and Snowbasin stakes
// live over HLS within the ?hls cap), cells 1–5 show the current page of stills (paged in Wall.tsx), cell 6 is the
// one featured YouTube player (loadVideoById on each turn, Solitude stake first). A cell that rotates carries a thin
// bar filling over its turn. Night: stake stills, then the set's ★ road cams, every 120 s.
import { useState } from 'preact/hooks';
import { RESORTS } from '../../../../config/resorts.ts';
import { WALL_NIGHT_STILL, WALL_NIGHT_STILL_S, WALL_PINNED, WALL_YT_FIRST } from '../../../../config/wall.ts';
import type { CamDef, ResortId } from '../../../shared/types.ts';
import { type CamApiState, camStates } from '../../data/cams.ts';
import { serverNow } from '../../data/snapshot.ts';
import type { WallParams } from '../../router.ts';
import { CamTile, liveSource, visibleCams, YouTubePlayer } from '../cams/index.ts';
import { flagPick } from '../pick-card/index.ts';
import { nightCams, topUp, ytOrder } from './rotation.ts';
import { Turn } from './Turn.tsx';

interface Props {
  params: WallParams;
  night: boolean;
  paused: boolean;
  /** Cells 1–5: this page's stills, and whether there is more than one page. */
  stills: CamDef[];
  paging: boolean;
  /** Rotation steps so far for cells 1–5 (weather pages included: it keys their turn bar) and the featured cell. */
  step: number;
  ytPage: number;
  /** featuredCams(): what the featured cell rotates through. */
  yts: readonly CamDef[];
  /** The ★ road cams that top up a short page (rotation.ts roadFill, visible ones only). */
  fill: readonly CamDef[];
}
type CamStates = ReadonlyMap<string, CamApiState>;

const CELLS = 9;
const [ALTA, ...LIVE_STAKES] = WALL_PINNED;
/** The still the featured cell shows while no YouTube stream plays (the rotation leaves it out then). */
export const FEATURE_STILL: string = WALL_NIGHT_STILL[WALL_YT_FIRST] ?? WALL_YT_FIRST;

/** The featured cell: a YouTube player reused across cams, or the cam's still when it cannot play. */
function Featured({ cam, turn, pick }: { cam: CamDef | null; turn: number; pick: ResortId | null }) {
  const [failed, setFailed] = useState<string | null>(null); // `${cam}@${turn}` errored: its still until the turn ends
  const live = cam ? liveSource(cam, camStates.value.get(cam.id)) : null;
  const down = cam !== null && failed === `${cam.id}@${turn}`;
  if (!cam || live?.type !== 'youtube' || down) {
    return (
      <CamTile id={cam?.id ?? FEATURE_STILL} variant="wall" pick={pick} note={down ? 'Stream restarting' : undefined} />
    );
  }
  const resort = cam.resort ? RESORTS[cam.resort].name : null;
  const title = resort ? `${resort} – ${cam.name}` : cam.name;
  return (
    <figure class="wall-yt" data-cam={cam.id} data-testid="wall-yt">
      <YouTubePlayer
        camId={cam.id}
        videoId={live.videoId}
        title={title}
        rewind={false}
        onEnd={() => setFailed(`${cam.id}@${turn}`)}
      />
      <figcaption class="wall-yt-cap">
        {pick !== null && cam.resort === pick ? (
          <span class="wall-star">
            <span aria-hidden="true">★ </span>
            <span class="sr-only">Today's pick: </span>
          </span>
        ) : null}
        {title}
      </figcaption>
    </figure>
  );
}

/** The cams the featured cell can play now (YouTube with a known stream); none means it shows FEATURE_STILL. */
export function featuredCams(set: WallParams['set'], states: CamStates, now: number): CamDef[] {
  return visibleCams(ytOrder(set), states, 'wall', now).filter(
    (d) => liveSource(d, states.get(d.id))?.type === 'youtube',
  );
}

/** The featured cell's cam for turn `ytPage`, or null (it then shows FEATURE_STILL). */
export const featuredAt = (yts: readonly CamDef[], ytPage: number): CamDef | null =>
  yts.length > 0 ? (yts[ytPage % yts.length] ?? null) : null;

/** What the featured cell shows this turn: its cam and that cam's -still twin, or FEATURE_STILL. Cells 1–5 skip them. */
export const featuredIds = (yt: CamDef | null): ReadonlySet<string> =>
  new Set(yt ? [yt.id, ...(yt.fallback?.slice(0, 1) ?? [])] : [FEATURE_STILL]);

/** Night cells without a down cam (the top-up `fill` holds those last). */
const nightUp = (list: readonly CamDef[], states: ReadonlyMap<string, CamApiState>): CamDef[] =>
  list.filter((d) => states.get(d.id)?.status !== 'offline' && states.get(d.id)?.online !== false);

export function WallGrid({ params, night, paused, stills, paging, step, ytPage, yts, fill }: Props) {
  const states = camStates.value;
  const pick = flagPick.value?.pick ?? null;
  const now = serverNow.value;

  if (night) {
    // Stakes first, then the set's ★ road cams one corridor at a time, topped up from every other corridor's, so all
    // 9 cells hold a picture before 06:30 whatever the set.
    return (
      <ul class="wall-grid" data-testid="wall-grid">
        {topUp(nightUp(visibleCams(nightCams(params.set), states, 'wall', now), states), fill, CELLS).map((d) => (
          <li key={d.id} class="wall-cell" data-testid="wall-tile" data-slot={d.isStake ? 'stake' : 'road'}>
            <CamTile cam={d} variant="wall" pick={pick} archive={d.id === ALTA} everyS={WALL_NIGHT_STILL_S} />
          </li>
        ))}
      </ul>
    );
  }

  const yt = featuredAt(yts, ytPage);
  // A turn key changes whenever the matching ticker restarts its period (Wall.tsx useTicker): step, set, seconds.
  const stillTurn = !paused && paging ? `${params.set}:${params.rotate}:${step}` : null;
  const ytTurn = !paused && yts.length > 1 ? `${params.set}:${params.yt}:${ytPage}` : null;
  return (
    <ul class="wall-grid" data-testid="wall-grid">
      <li key={ALTA} class="wall-cell" data-testid="wall-tile" data-slot="pinned">
        <CamTile id={ALTA} variant="wall" pick={pick} archive />
      </li>
      {LIVE_STAKES.map((id) => (
        <li key={id} class="wall-cell" data-testid="wall-tile" data-slot="pinned">
          <CamTile id={id} variant="wall" pick={pick} autoLive />
        </li>
      ))}
      {stills.map((d) => (
        <li key={d.id} class="wall-cell" data-testid="wall-tile" data-slot="rotating">
          <CamTile cam={d} variant="wall" pick={pick} />
          {stillTurn ? <Turn key={stillTurn} s={params.rotate} /> : null}
        </li>
      ))}
      <li key="featured" class="wall-cell" data-testid="wall-tile" data-slot="featured">
        <Featured cam={yt} turn={ytPage} pick={pick} />
        {ytTurn ? <Turn key={ytTurn} s={params.yt} /> : null}
      </li>
    </ul>
  );
}
