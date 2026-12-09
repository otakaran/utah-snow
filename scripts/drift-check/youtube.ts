// (d) The YouTube iframe ids on the Solitude, Brighton and Deer Valley webcam pages, judged against what the live
// site serves (GET /api/cams), never against config seeds: production discovery follows id changes by itself. Each
// page video gets its title (keyless oEmbed) and the first slot whose title regex matches (as the Worker's
// matchSlot). Served by the site -> fine. The slot is live on another id -> a note. The slot is not live -> the
// video goes into the `yt` observation, and the Worker adopts it (sources/youtube/observed.ts): that is how a stream
// on a channel discovery cannot see (Solitude's Summit Express, 2026-11-09) reaches its slot. A title no slot
// matches is a new upstream stream, a note. CamStreamer handles (Deer Valley lists most as click-to-play
// `data-stream-id` buttons) are compared with config: differences are notes.
import { SITE } from '../../config/site.ts';
import { SLOTS, type YtSlot } from '../../config/youtube.ts';
import { arr, obj, str, tryJson } from '../../src/shared/json.ts';
import { OBS_LIMITS } from '../../src/shared/observe.ts';
import type { ObsVideo } from '../../src/shared/types.ts';
import { newSite, type SiteResult } from './diff.ts';
import { capture, get, pageFailed } from './http.ts';

type Resort = keyof typeof SLOTS;
const PAGES: Record<Resort, { site: string; url: string }> = {
  solitude: { site: 'Solitude', url: 'https://www.solitudemountain.com/mountain-and-village/webcams' },
  brighton: { site: 'Brighton', url: 'https://www.brightonresort.com/conditions' },
  'deer-valley': { site: 'Deer Valley', url: 'https://www.deervalley.com/explore-the-mountain/webcams' },
};
const YT_RE = /youtube(?:-nocookie)?\.com\/embed\/([A-Za-z0-9_-]{11})/g;
const CS_RE = /camstreamer\.com\/embed\/([A-Za-z0-9]{20,})/g;
const CS_BUTTON_RE = /data-stream-id="([A-Za-z0-9]{20,})"/g;
const YT_ID_RE = new RegExp(YT_RE.source); // first match only
const GONE = new Set([400, 401, 404]); // oEmbed for a removed, private or malformed video
const REAL_PAGE_RE = /webcam|conditions/i; // in the visible text of every real page; not in a script-only wall
const SCRIPT_RE = /<script[\s\S]*?<\/script>/gi;

/** What the site serves per cam id: its YouTube id and whether it is live. */
export type Served = ReadonlyMap<string, { live: boolean; videoId: string | null }>;

/** GET /api/cams of the live site, or why it could not be read (then no YouTube page is judged). */
export async function servedCams(): Promise<Served | string> {
  const got = await get(`${SITE.origin}/api/cams`, { accept: 'application/json' });
  if (!got.ok) return got.reason;
  const cams = arr(obj(tryJson(got.text))?.cams);
  if (cams.length === 0) return 'no cams in the answer';
  const out = new Map<string, { live: boolean; videoId: string | null }>();
  for (const c of cams.map((x) => obj(x) ?? {})) {
    const live = obj(c.live);
    const id = str(c.id);
    if (id) out.set(id, { live: c.status === 'live', videoId: live?.type === 'youtube' ? str(live.videoId) : null });
  }
  return out;
}

export type Verdict = { kind: 'ok' } | { kind: 'note'; text: string } | { kind: 'heal'; cam: string; text: string };

/** How one page video compares with the site (pure). */
export function judge(slots: readonly YtSlot[], served: Served, id: string, title: string | null): Verdict {
  if ([...served.values()].some((s) => s.videoId === id)) return { kind: 'ok' };
  if (title === null) return { kind: 'note', text: `no title for \`${id}\`, so it was not judged` };
  const slot = slots.find((s) => s.re.test(title));
  if (!slot)
    return { kind: 'note', text: `new upstream stream "${title}" (\`${id}\`): no slot matches; nothing broken` };
  const s = served.get(slot.cam);
  if (s?.live) {
    return {
      kind: 'note',
      text: `the page shows \`${id}\` "${title}"; the site serves ${slot.cam} live on \`${s.videoId}\``,
    };
  }
  const was = s?.videoId ? `\`${s.videoId}\`, not live` : 'nothing';
  return { kind: 'heal', cam: slot.cam, text: `${slot.cam}: sent \`${id}\` "${title}" (the site served ${was})` };
}

export interface PageVideo {
  id: string;
  title: string | null; // null: oEmbed gave no title
  gone: boolean; // oEmbed says YouTube no longer serves it
}

/** The page videos to send for adoption, the report lines, and how many ids could not be judged (pure). */
export function planHeal(slots: readonly YtSlot[], served: Served, videos: readonly PageVideo[]) {
  const out = { heal: [] as ObsVideo[], healed: [] as string[], notes: [] as string[], unjudged: 0 };
  for (const v of videos) {
    if (v.gone) {
      out.notes.push(`the page embeds \`${v.id}\`, which YouTube no longer serves`);
      continue;
    }
    const verdict = judge(slots, served, v.id, v.title);
    if (verdict.kind === 'note') {
      if (v.title === null) out.unjudged++;
      out.notes.push(verdict.text);
    }
    if (verdict.kind !== 'heal' || out.heal.length >= OBS_LIMITS.videos) continue;
    out.heal.push({ id: v.id, title: (v.title ?? '').slice(0, OBS_LIMITS.title) });
    out.healed.push(verdict.text);
  }
  return out;
}

async function title(id: string): Promise<{ title: string | null; gone: boolean }> {
  const watch = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`);
  const got = await get(`https://www.youtube.com/oembed?format=json&url=${watch}`, { accept: 'application/json' });
  if (got.ok) return { title: str(obj(tryJson(got.text))?.title), gone: false };
  return { title: null, gone: GONE.has(got.status) };
}

/** CamStreamer handles on a page: full embed URLs plus click-to-play buttons, deduplicated in page order. */
export function pageHandles(html: string): string[] {
  return [...new Set([...capture(html, CS_RE), ...capture(html, CS_BUTTON_RE)])];
}

/** The YouTube id a CamStreamer handle redirects to (HEAD, redirect manual, as the Worker does). */
async function resolveHandle(handle: string): Promise<string | null> {
  const got = await get(`https://camstreamer.com/embed/${handle}`, { head: true, manual: true });
  return got.ok ? (YT_ID_RE.exec(got.location ?? '')?.[1] ?? null) : null;
}

export async function checkYoutube(resort: Resort, served: Served | string): Promise<SiteResult> {
  const { site, url } = PAGES[resort];
  const r = newSite(site, url);
  const page = await get(url);
  if (!page.ok) return pageFailed(r, 'the webcam page', page);
  if (typeof served === 'string') {
    r.unreachable = `the site's /api/cams: ${served}`;
    return r;
  }
  const slots: readonly YtSlot[] = SLOTS[resort];
  const ids = capture(page.text, YT_RE);
  const handles = slots.flatMap((s) => (s.camstreamer ? [s.camstreamer] : []));
  const live = pageHandles(page.text);
  if (ids.length === 0 && live.length === 0 && !REAL_PAGE_RE.test(page.text.replace(SCRIPT_RE, ''))) {
    r.unreachable = `the webcam page: HTTP ${page.status} without the page text (bot wall?)`; // Imperva script-only 200
    return r;
  }
  if (ids.length === 0 && handles.length === 0) r.needsCode.push('no YouTube iframes on the page (layout changed)');

  const videos: PageVideo[] = [];
  for (const id of ids) videos.push({ id, ...(await title(id)) });
  const plan = planHeal(slots, served, videos);
  r.notes.push(...plan.notes);
  r.healed.push(...plan.healed);
  // [] says "the page was read and nothing needs adopting". A page id left unjudged (oEmbed failed for a passing
  // reason) sends nothing for the resort, so yesterday's pending candidate is not replaced by an empty list.
  if (plan.unjudged === 0) r.observe = { yt: { [resort]: plan.heal } };
  else r.notes.push(`nothing sent: ${plan.unjudged} page id(s) had no title this run; the last observation stays`);

  const labels: Record<string, string> = {};
  for (const s of slots) if (s.camstreamer) labels[s.camstreamer] = s.cam;
  for (const h of live.filter((x) => !handles.includes(x))) {
    const id = await resolveHandle(h);
    const t = id ? (await title(id)).title : null;
    labels[h] = id ? `${id}${t ? ` "${t}"` : ''}` : 'does not resolve to a YouTube id';
  }
  if (handles.length > 0) r.checks.push({ what: 'CamStreamer handles', expected: handles, live, labels });
  return r;
}
