// People-facing names for source row ids ('resort:alta' -> 'Alta report') and for a resort row's weather source
// ('snowbird-sensors' -> 'Snowbird sensors'): the header popover, the system status line, the pick's Inputs list and
// the resort Now panel. An unknown id passes through, so a new source still shows something.
import { RESORTS } from '../../../config/resorts.ts';
import { CORRIDORS } from '../../../config/roads.ts';
import type { Corridor, ResortId } from '../../shared/types.ts';

const FIXED: Record<string, string> = {
  'alta:weather': 'Alta weather station',
  'avy:uac': 'Utah Avalanche Center',
  'cams:status': 'Cam status',
  'hdrelay:config': 'HDRelay cams',
  'nws:afd': 'NWS forecast discussion',
  'nws:alerts': 'NWS alerts',
  'nws:points': 'NWS grid points',
  obs: 'NWS weather stations',
  snotel: 'SNOTEL snow sensors',
  'stake:alta': 'Alta snow stake',
  'stake:skiutah': 'Ski Utah snow stakes',
  'udot:cams': 'UDOT cams',
  'yt:state': 'YouTube streams',
};

const resortName = (id: string): string | null => (id in RESORTS ? RESORTS[id as ResortId].name : null);

export function sourceLabel(id: string): string {
  const fixed = FIXED[id];
  if (fixed) return fixed;
  const [kind = '', a = '', b = ''] = id.split(':');
  const name = resortName(a);
  if (kind === 'resort' && name) return `${name} report`;
  if (kind === 'nws' && name && (b === 'summit' || b === 'base')) return `NWS ${name} ${b}`;
  if (kind === 'roads' && a in CORRIDORS) return `UDOT ${CORRIDORS[a as Corridor].label}`;
  return id;
}

const WEATHER_SRC: Record<string, string> = {
  alta: 'Alta weather station',
  'snowbird-sensors': 'Snowbird sensors',
  mtnpowder: 'resort report',
  snowbasin: 'Snowbasin report',
  none: 'no live observation',
};

/** A resort row's `weather.src` as words. */
export const weatherSrcLabel = (src: string | null | undefined): string => WEATHER_SRC[src ?? 'none'] ?? src ?? '';

/** 'Snowbird sensors · NWS HDP'; a resort without its own reading names only the stations ('NWS BRW · UTBTN'). */
export function weatherSources(src: string | null | undefined, station: string | null): string {
  if (!station) return weatherSrcLabel(src);
  return (src ?? 'none') === 'none' ? `NWS ${station}` : `${weatherSrcLabel(src)} · NWS ${station}`;
}
