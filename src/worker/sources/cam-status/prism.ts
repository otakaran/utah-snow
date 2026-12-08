// Prism cams (kind prism): ONE cam_init call for all four (spec §5.4, §6.4) plus one HEAD per cam still on GCS.
// cam_init answers from different caches per request: `current.time` and images[] lag 0-60 min at random, which
// turned healthy cams STALE at the hourly check. So the still's HEAD (`?t={minute}`: a plain one gets GCS's edge
// copy, up to 1 h old) sets asOf by its ETag (GCS sends the body's MD5: a frozen uploader still goes stale), and
// cam_init only falls back to the newest epoch it lists (`current.time`, images[].time; never mysqlTime, which is
// local and DST-ambiguous), never older than the previous asOf. cam-status.ts applies the HEADs after cam_init.
// path = current.imagePath without its `000NN/` prefix (the raw imagePath 404s on GCS), else the last images[].path.
// The cam_init URL, path format, epoch floor and cam numbers here are also the timelapse's (frames/prism.ts).
import { CAMS } from '../../../../config/cams/index.ts';
import { SITE } from '../../../../config/site.ts';
import { num } from '../../../shared/num.ts';
import { httpDateToMs, isoToMs, isoUtc, MIN } from '../../../shared/time.ts';
import type { CamDef, CamStatusEntry } from '../../../shared/types.ts';
import { cleanEtag, etagSince, stillBase } from './probe.ts';
import type { EntryPatch, KindCheck, Probe } from './types.ts';

/** images[].path: 'YYYY/MM/DD/HH-MM' (Denver wall time). */
export const PRISM_PATH_RE = /^\d{4}\/\d{2}\/\d{2}\/\d{2}-\d{2}$/;
export const PRISM_MIN_EPOCH_S = 1_600_000_000; // 2020-09: anything older is junk

/** The cam's Prism number from its still URL: { n: '88', pad: '00088' } from `prism-cam-00088/`. */
export function prismCam(def: CamDef): { n: string; pad: string } | null {
  const pad = /\/prism-cam-(\d{5})\//.exec(def.still.card)?.[1];
  return pad ? { n: String(Number(pad)), pad } : null;
}

/** cam_init for these cam numbers. `url` is mandatory (an empty body without it); no `callback`, so it is JSON. */
export const camInitUrl = (ns: readonly string[]): string =>
  'https://php.prismcam.com/public/helpers/cam_init.php' +
  `?cams=${ns.join(',')}&pages=&url=${encodeURIComponent(`${SITE.origin.replace(/^https?:/, '')}/`)}`;

/** Prism cams with their cam number. */
export const PRISM_CAMS = (CAMS as readonly CamDef[])
  .filter((c) => c.kind === 'prism')
  .flatMap((c) => {
    const cam = prismCam(c);
    return cam ? [{ id: c.id, n: cam.n, still: stillBase(c.still.card) }] : [];
  });

export const CAM_INIT_URL = camInitUrl(PRISM_CAMS.map((c) => c.n));

interface PrismCam {
  id?: unknown;
  cam?: { camStatus?: unknown };
  current?: { imagePath?: unknown; time?: unknown };
  images?: { time?: unknown; path?: unknown }[];
}

function epochS(v: unknown, now: number): number | null {
  const s = num(v);
  return s !== null && s >= PRISM_MIN_EPOCH_S && s <= now / 1000 + 3600 ? s : null;
}

function pathOf(c: PrismCam, images: NonNullable<PrismCam['images']>): string | undefined {
  const cur = typeof c.current?.imagePath === 'string' ? c.current.imagePath.replace(/^\d{5}\//, '') : '';
  if (PRISM_PATH_RE.test(cur)) return cur;
  const last = images[images.length - 1]?.path;
  return typeof last === 'string' && PRISM_PATH_RE.test(last) ? last : undefined;
}

function entry(c: PrismCam, now: number, prev: CamStatusEntry | undefined): EntryPatch {
  const images = Array.isArray(c.images) ? c.images : [];
  const times = images.map((i) => epochS(i?.time, now)).filter((t): t is number => t !== null);
  const cur = epochS(c.current?.time, now);
  const newest = Math.max(cur ?? 0, ...times) * 1000;
  const t = newest > 0 ? Math.max(newest, isoToMs(prev?.asOf) ?? 0) : null;
  const status = c.cam?.camStatus;
  const out: EntryPatch = {
    online: status === undefined || status === null ? null : String(status) === '1',
    archive: {
      first: times.length ? isoUtc(Math.min(...times) * 1000) : null,
      last: times.length ? isoUtc(Math.max(...times) * 1000) : null,
      enabled: times.length > 0,
    },
  };
  if (t !== null) out.asOf = isoUtc(t);
  const path = pathOf(c, images);
  if (path) out.path = path;
  return out;
}

/** One still HEAD: asOf = when its ETag was first seen (else Last-Modified). Online stays cam_init's call. */
function still(probe: Probe, now: number, prev: CamStatusEntry | undefined): EntryPatch | null {
  if (probe.status !== 200) return null;
  const etag = cleanEtag(probe.etag);
  if (etag) {
    const at = etagSince(prev, etag, probe.lastModified, now);
    return { asOf: at, etag, etagSince: at };
  }
  const lm = httpDateToMs(probe.lastModified);
  return lm === null ? null : { asOf: isoUtc(lm) };
}

export const prism: KindCheck = {
  name: 'prism',
  requests: (now) =>
    PRISM_CAMS.length
      ? [
          { key: 'prism', url: CAM_INIT_URL, method: 'GET', json: true },
          ...PRISM_CAMS.map((c) => ({
            key: `prism:${c.id}`,
            url: `${c.still}?t=${Math.floor(now / MIN)}`,
            method: 'HEAD' as const,
            json: false,
          })),
        ]
      : [],
  read(id, probe, { now, prev }) {
    if (id) {
      const patch = still(probe, now, prev[id]);
      return patch ? { [id]: patch } : null;
    }
    const cams = (probe.body as { cams?: unknown } | undefined)?.cams;
    if (probe.status !== 200 || !Array.isArray(cams)) return null;
    const out: Record<string, EntryPatch> = {};
    for (const def of PRISM_CAMS) {
      const c = (cams as PrismCam[]).find((x) => x && String(x.id) === def.n);
      if (c) out[def.id] = entry(c, now, prev[def.id]); // a cam missing from the answer keeps its previous entry
    }
    return Object.keys(out).length ? out : null;
  },
};
