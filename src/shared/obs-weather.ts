// A resort's "now" weather with its gaps filled from the NWS stations the snapshot already carries (review weather#02):
// Brighton's feed has no weather at all, Solitude's none at the summit, Snowbasin's summit wind comes from obs (§5.5).
// Each null field is filled on its own, from one station, and only from a reading under 3 h old: Snowbasin's OGP is
// often gust-only, so a gust can arrive without a speed. The station id comes back so the UI can tag the filled
// values ('· NWS BRW'): Alta's HDP is Snowbird's Hidden Peak, and BRW stands in for Solitude 3.8 km east. Pure.
import { RESORTS, type ResortDef } from '../../config/resorts.ts';
import { HOUR, isoToMs } from './time.ts';
import type { ObsNow, ResortId, WeatherNow } from './types.ts';

/** A station reading older than this is not "now" (nws-obs FRESH_MS); the pick's gust gate reads it too. */
export const READING_FRESH_MS = 3 * HOUR;

const COMPASS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];

/** Degrees -> the 16-point compass ('SW' for 214.6°). */
export const compass = (deg: number): string => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16] ?? 'N';

/** A stamped reading at most 3 h old at `nowMs` (an unstamped one is never "now" here). */
export function readingFresh(at: string | null | undefined, nowMs: number): boolean {
  const ms = isoToMs(at ?? null);
  return ms !== null && nowMs - ms <= READING_FRESH_MS;
}

export interface FilledWeather {
  weather: Partial<WeatherNow>;
  /** The NWS stations that filled a field ('BRW', 'BRW · UTBTN'), else null. */
  station: string | null;
  /** The station that filled the summit wind or gust (the card's wind tag), else null. */
  windFrom: string | null;
  /** Only the gust came from `windFrom`; the sustained wind is the resort's own (Alta: Collins plus Hidden Peak). */
  gustOnly: boolean;
  /** When the filled readings were observed (the newest), else null. */
  at: string | null;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** `weather` with each missing summit field (and the base temperature) filled from a fresh NWS station reading. */
export function withObs(
  id: ResortId,
  weather: Partial<WeatherNow> | null | undefined,
  obs: Record<string, ObsNow> | null | undefined,
  nowMs: number,
): FilledWeather {
  const def: ResortDef = RESORTS[id];
  const w: Partial<WeatherNow> = { ...(weather ?? {}) };
  const used = new Set<string>();
  let windFrom: string | null = null;
  let gustOnly = false;
  let at: string | null = null;
  const take = (st: ObsNow) => {
    used.add(st.station);
    if (st.at && (!at || (isoToMs(st.at) ?? 0) > (isoToMs(at) ?? 0))) at = st.at;
  };
  const top = obs?.[def.obs.summitGust ?? def.obs.summit];
  if (top && readingFresh(top.at, nowMs)) {
    if (!isNum(w.summitWindMph) && isNum(top.windMph)) {
      w.summitWindMph = top.windMph;
      if (!w.windDir && isNum(top.dirDeg)) w.windDir = compass(top.dirDeg);
      take(top);
      windFrom = top.station;
    }
    // A borrowed gust below the resort's own sustained wind (another ridge) says nothing: leave it out.
    const own = isNum(w.summitWindMph) && windFrom === null ? w.summitWindMph : null;
    if (!isNum(w.summitGustMph) && isNum(top.gustMph) && (own === null || top.gustMph >= own)) {
      w.summitGustMph = top.gustMph;
      take(top);
      gustOnly = windFrom === null && own !== null;
      windFrom = top.station;
    }
    if (!isNum(w.summitTempF) && isNum(top.tempF)) {
      w.summitTempF = top.tempF;
      take(top);
    }
  }
  const base = obs?.[def.obs.base];
  if (base && readingFresh(base.at, nowMs) && !isNum(w.baseTempF) && isNum(base.tempF)) {
    w.baseTempF = base.tempF;
    take(base);
  }
  return { weather: w, station: used.size ? [...used].join(' · ') : null, windFrom, gustOnly, at };
}
