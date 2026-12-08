// TV wall (spec §8.4, #/wall at 1920x1080, always dark, no app header or footer): 3fr = the 3x3 cam grid with the
// 7-day week strip under it, 1fr = the sidebar. Cells 1–5 page every `rotate` s, the featured YouTube cell every
// `yt` s; after every `wx` cam pages the weather page (WallWeather) takes the 3fr for one period, the cams staying
// mounted but hidden (their players pause off screen). Space pauses all of it. Other wide screens get the 1920x1080
// canvas zoomed to fit; screens under WALL_MIN_WIDTH get the launcher (WallLaunch) instead.
// Night (outside 06:30–18:30 local): stakes, roads and the forecast only, as stills, under the --wall-dim veil; the
// weather page keeps its cadence.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { WALL_CANVAS, WALL_DAY, WALL_MIN_WIDTH, WALL_SETS } from '../../../../config/wall.ts';
import { isBetweenLocal, localDate } from '../../../shared/time.ts';
import type { CamDef } from '../../../shared/types.ts';
import { camStates } from '../../data/cams.ts';
import { startOpenMeteo } from '../../data/open-meteo.ts';
import { units } from '../../data/settings.ts';
import { serverNow, snapshot } from '../../data/snapshot.ts';
import { parseHash, type WallParams, wallHref } from '../../router.ts';
import { tileStillUrl, visibleCams } from '../cams/index.ts';
import { weekDates, weekRows } from '../conditions/index.ts';
import { flagPick } from '../pick-card/index.ts';
import { useKiosk, useWallReliability } from './reliability.ts';
import {
  ownRoadIds,
  pageCount,
  ROTATING,
  roadFill,
  setCams,
  stepSet,
  upFirst,
  wallPage,
  wxSequence,
} from './rotation.ts';
import { featuredAt, featuredCams, featuredIds, WallGrid } from './WallGrid.tsx';
import { WallLaunch } from './WallLaunch.tsx';
import { WallSidebar } from './WallSidebar.tsx';
import { WallWeather } from './WallWeather.tsx';
import { WeekStrip } from './WeekStrip.tsx';
import { stormHeadline } from './weather-view.ts';

const fitNow = (force: boolean): number | null =>
  innerWidth < WALL_MIN_WIDTH && !force
    ? null
    : Math.min(innerWidth / WALL_CANVAS.width, innerHeight / WALL_CANVAS.height);

/**
 * The canvas zoom that fits the window (1 at 1920x1080), or null under WALL_MIN_WIDTH unless `force` (the launcher's
 * "Open anyway"); follows resizes.
 */
function useFit(force: boolean): number | null {
  const [fit, setFit] = useState(() => fitNow(force));
  useEffect(() => {
    const on = () => setFit(fitNow(force));
    on();
    addEventListener('resize', on);
    return () => removeEventListener('resize', on);
  }, [force]);
  return fit;
}

const PRELOAD_LEAD_MS = 3000;

/**
 * About PRELOAD_LEAD_MS before each page flip, loads the next page's stills (new Image(), the URL the tile will ask
 * for), so the new cells show a picture at once instead of loading in place.
 */
function usePreloadNext(next: () => CamDef[], step: number, on: boolean, rotateS: number): void {
  const latest = useRef(next);
  latest.current = next;
  const held = useRef<HTMLImageElement[]>([]);
  useEffect(() => {
    if (!on) return;
    const t = setTimeout(
      () => {
        const at = Date.now() + PRELOAD_LEAD_MS; // use-still asks for its URL by the local clock at mount
        const states = camStates.peek();
        held.current = latest.current().flatMap((d) => {
          const url = tileStillUrl(d, states, 'wall', at);
          if (!url) return [];
          const img = new Image();
          img.referrerPolicy = 'no-referrer';
          img.src = url;
          return [img];
        });
      },
      Math.max(0, rotateS * 1000 - PRELOAD_LEAD_MS),
    );
    return () => clearTimeout(t);
  }, [step, on, rotateS]);
}

/** A counter that steps every `seconds` while not paused (one cell group's rotation); a new `reset` restarts it. */
function useTicker(seconds: number, paused: boolean, reset: string): number {
  const [n, setN] = useState(0);
  useEffect(() => setN(0), [reset]);
  // `reset` also restarts the interval, so a new set gets a full period.
  useEffect(() => {
    if (paused) return;
    const t = setInterval(() => setN((x) => x + 1), seconds * 1000);
    return () => clearInterval(t);
  }, [seconds, paused, reset]);
  return n;
}

function TvWall({ params, fit }: { params: WallParams; fit: number }) {
  const now = serverNow.value;
  const night = !isBetweenLocal(now, WALL_DAY.from, WALL_DAY.to);
  const [paused, setPaused] = useState(false);
  const step = useTicker(params.rotate, paused, params.set); // a new set starts at its heroes
  const ytPage = useTicker(params.yt, paused, params.set);
  const { weather, camPage } = wxSequence(step, params.wx);
  useWallReliability();
  // Open-Meteo feeds only the weather page's hourly lanes (60 min refresh on the wall, open-meteo.ts).
  useEffect(() => {
    if (params.wx > 0) startOpenMeteo();
  }, [params.wx]);
  const kiosk = useKiosk({
    page: (dir) => {
      // From the URL, not the render: a second key press can land before the route re-renders.
      const r = parseHash(location.hash, params);
      const cur = r?.name === 'wall' ? r.params : params;
      location.replace(wallHref({ ...cur, set: stepSet(WALL_SETS, cur.set, dir) }));
    },
    togglePause: () => setPaused((p) => !p),
  });
  const states = camStates.value;
  const yts = featuredCams(params.set, states, now);
  const featured = featuredIds(featuredAt(yts, ytPage));
  // A fixed list (page boundaries never move): no "No preview" cells (a cam whose tile would have no still; the
  // featured cell still plays a stream without one). What the featured cell shows this turn (the Solitude stake live
  // or as its still) is swapped out of the page it is on, so no stake shows twice (wallPage).
  const pictured = (list: readonly CamDef[]) =>
    visibleCams(list, states, 'wall', now).filter((d) => tileStillUrl(d, states, 'wall', now) !== null);
  const isDown = (d: CamDef) => states.get(d.id)?.status === 'offline' || states.get(d.id)?.online === false;
  const { rotating, fill } = upFirst(pictured(setCams(params.set)), pictured(roadFill(params.set)), isDown);
  // A short page (the stakes set, a cam set with few working cams; WallGrid at night) tops up from the ★ road cams.
  const pages = pageCount(rotating.length, ROTATING);
  const own = ownRoadIds(params.set);
  const page = (n: number) => wallPage(rotating, n, ROTATING, featured, fill, own);
  const nextPage = wxSequence(step + 1, params.wx).camPage;
  usePreloadNext(() => page(nextPage), step, !paused && !night && pages > 1, params.rotate);

  // NWS week rows for the strip and the weather page: rebuilt per snapshot, local day and units, not every render.
  const u = units.value;
  const today = localDate(now);
  const forecast = snapshot.value?.forecast;
  const rows = useMemo(() => weekRows(forecast, weekDates(today), u), [forecast, today, u]);
  const storm = useMemo(() => stormHeadline(rows, u), [rows, u]);
  const pick = flagPick.value?.pick ?? null;

  const cls = ['wall', night && 'wall-night', kiosk.idle && 'wall-idle'].filter(Boolean).join(' ');
  return (
    <div
      class={cls}
      style={{ width: `${WALL_CANVAS.width}px`, height: `${WALL_CANVAS.height}px`, zoom: fit }}
      data-testid="wall"
      data-night={night ? 'true' : 'false'}
      data-set={params.set}
    >
      <h1 class="sr-only">Utah Snow TV wall</h1>
      <div class="wall-left">
        <div class="wall-cams" hidden={weather}>
          <WallGrid
            params={params}
            night={night}
            paused={paused}
            stills={page(camPage)}
            paging={pages > 1}
            step={step}
            ytPage={ytPage}
            yts={yts}
            fill={fill}
          />
          <WeekStrip rows={rows} storm={storm?.date ?? null} pick={pick} units={u} />
        </div>
        {weather ? (
          <WallWeather
            rows={rows}
            storm={storm}
            pick={pick}
            units={u}
            now={now}
            forecast={forecast}
            turn={paused ? null : `${params.set}:${params.rotate}:${step}`}
            rotate={params.rotate}
          />
        ) : null}
      </div>
      <WallSidebar
        now={now}
        night={night}
        set={params.set}
        paused={paused}
        page={weather ? 'weather' : night || pages < 2 ? null : [(camPage % pages) + 1, pages]}
      />
      <button
        type="button"
        class="btn wall-kiosk"
        onClick={kiosk.toggleFullscreen}
        aria-pressed={kiosk.fullscreen}
        title="Full screen (F). ←/→ change the set, Space pauses."
      >
        {kiosk.fullscreen ? 'Exit full screen' : 'Full screen'}
      </button>
    </div>
  );
}

export function Wall({ params }: { params: WallParams }) {
  const fit = useFit(params.force === true);
  return fit === null ? <WallLaunch params={params} now={serverNow.value} /> : <TvWall params={params} fit={fit} />;
}
