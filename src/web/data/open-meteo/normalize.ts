// Fetch-time snowfall normalizer for a fresh Open-Meteo payload (review weather#01, #03). Runs exactly once, in
// open-meteo.ts on the response, never on the cached copy (neither step is idempotent):
// - NBM: its repeated 6-hour block totals are spread back to per-hour values (nbm-snow.ts).
// - ECMWF and GFS (HRRR once MODEL_SNOW.hrrrAt12): the 7:1 snowfall is rescaled to 12:1, hourly and daily.
import { MODEL_SNOW } from '../../../../config/strategy.ts';
import { HOUR, isoLocal } from '../../../shared/time.ts';
import type { OmLocation, OmModel, OmSeries } from '../open-meteo.ts';
import { fixNbmSnow } from './nbm-snow.ts';

/** Models whose snowfall is rescaled to MODEL_SNOW.ratio. */
export const SCALED_MODELS: readonly OmModel[] = MODEL_SNOW.hrrrAt12
  ? ['ecmwf_ifs', 'ncep_gfs_global', 'ncep_hrrr_conus']
  : ['ecmwf_ifs', 'ncep_gfs_global'];

const MODEL_NAME: Partial<Record<OmModel, string>> = {
  ecmwf_ifs: 'ECMWF',
  ncep_gfs_global: 'GFS',
  ncep_hrrr_conus: 'HRRR',
};

/** 'ECMWF/GFS at 12:1': the note the model panels print. */
export const MODEL_RATIO_NOTE = `${SCALED_MODELS.map((m) => MODEL_NAME[m]).join('/')} at ${MODEL_SNOW.ratio}:1`;

/** The hourly part of NBM reaches run + 36 h; a block repeat never starts sooner than a day after the fetch. */
const NBM_HOURLY_MIN_MS = 24 * HOUR;

const FACTOR = MODEL_SNOW.ratio / MODEL_SNOW.openMeteoRatio;
const round3 = (v: number): number => Math.round(v * 1000) / 1000;

function scale(series: OmSeries, key: string): OmSeries {
  const arr = series[key];
  if (!Array.isArray(arr)) return series;
  const next = (arr as (number | null)[]).map((v) => (typeof v === 'number' ? round3(v * FACTOR) : v));
  return { ...series, [key]: next };
}

/** One location with ECMWF/GFS (and HRRR when enabled) snowfall at 12:1. */
export function scaleModelSnow(loc: OmLocation): OmLocation {
  let hourly = loc.hourly;
  let daily = loc.daily;
  for (const m of SCALED_MODELS) {
    hourly = scale(hourly, `snowfall_${m}`);
    daily = scale(daily, `snowfall_sum_${m}`);
  }
  return { ...loc, hourly, daily };
}

/** Every location of a fresh payload fetched at `atMs` (server time), normalized once. */
export function normalizeOm(data: OmLocation[], atMs: number): OmLocation[] {
  const notBefore = isoLocal(atMs + NBM_HOURLY_MIN_MS).slice(0, 16);
  return data.map((loc) => scaleModelSnow(fixNbmSnow(loc, notBefore)));
}
