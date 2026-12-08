// roads -> roads:{lcc,bcc,parleys,snowbasin} + udot:roads (spec §5.4, §5.6, Appendix B udot-wp / udot-list / udot-api).
// Keyless by default: the three UDOT WordPress feeds plus /List/GetData, which has answered 403 to Worker egress
// (then the rows come from WP alone; see roads/fetch.ts). With UDOT_API_KEY (ctx.keyed.udot) the RoadConditions,
// MountainPasses, MessageSigns and event lists come from api/v2, each falling back to its keyless List pages in the
// same tick when the key call fails. udot:roads records the mode and the travel-sign canary for /api/health.
// Resort cross-checks: Snowbird roads/parking/alerts and Brighton reportpal-roads are fetched here; Alta, Brighton
// comments and Deer Valley come from their last-good rows (`reads`).
import { CORRIDORS } from '../../../config/roads.ts';
import type { Corridor } from '../../shared/types.ts';
import { RESORT_ROWS } from './roads/cross.ts';
import { BRIGHTON_ROADS, fetchRoads, roadsBudget, wpUrl } from './roads/fetch.ts';
import { UDOT_ROW } from './roads/mode.ts';
import { parseRoads, rowId } from './roads/parse.ts';
import type { RoadsRaw } from './roads/raw.ts';
import { listUrl } from './roads/udot-list.ts';
import type { Source } from './types.ts';

export type { RoadsRaw } from './roads/raw.ts';

const wpProbe = (c: Corridor): string => wpUrl(CORRIDORS[c].wpSite).replace('per_page=50', 'per_page=1');

export const roads: Source<RoadsRaw> = {
  id: 'roads',
  staleAfterMin: 25,
  rows: [...(Object.keys(CORRIDORS) as Corridor[]).map(rowId), UDOT_ROW],
  reads: RESORT_ROWS, // last-good resort rows for the Alta, Brighton and Deer Valley cross-checks
  maxSubrequests: roadsBudget,
  probes: [
    { hostId: 'udot-wp-cc', url: wpProbe('lcc') },
    { hostId: 'udot-wp-wb', url: wpProbe('parleys') },
    { hostId: 'udot-wp-ov', url: wpProbe('snowbasin') },
    { hostId: 'udot-list', url: listUrl('MountainPasses', 0, '', 1) },
    { hostId: 'snowbird-roads', url: 'https://api.snowbird.com/api/v1/dor/drupal/roads' },
    { hostId: 'brighton-roads', url: BRIGHTON_ROADS },
  ],
  fetch: fetchRoads,
  parse: parseRoads,
};
