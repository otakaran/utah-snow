// Snapshot store (spec §8.8): polls /api/snapshot with cache:'no-cache' so the browser revalidates via
// If-None-Match; an unchanged ETag skips parsing. Polls only while visible, plus once on focus.
// X-Build feeds the redeploy guard. Also owns the server clock: skew = response Date header - local time, and
// serverNow = Date.now() + skew. `snapshot` is the Worker's body with the browser's MtnPowder rows laid over it
// (data/mtnpowder.ts), so every view sees a browser-fetched Solitude / Deer Valley block without knowing about it.
import { computed, signal } from '@preact/signals';
import { soldOutInForce } from '../../shared/observe.ts';
import { isoToMs } from '../../shared/time.ts';
import type { Snapshot } from '../../shared/types.ts';
import { noteBuildHeader } from '../lib/build-guard.ts';
import { browserRows, overlayBrowser, startMtnPowder } from './mtnpowder.ts';

const CACHE_KEY = 'utahsnow.snap';
const TICK_MS = 15_000;
const FOCUS_GAP_MS = 10_000;
const FETCH_TIMEOUT_MS = 15_000;
const FIRST_RETRY_MS = [5_000, 15_000, 30_000]; // a failed first load (5xx): try again soon, then the normal cadence

const server = signal<Snapshot | null>(readCache()); // the Worker's /api/snapshot body (cached, then polled)
/** What every view reads: the Worker's snapshot plus newer browser-fetched MtnPowder rows (meta.via 'browser'). */
export const snapshot = computed(() => overlayBrowser(server.value, browserRows.value));
export const snapshotError = signal<string | null>(null); // HTTP or payload problem; data may still be cached
export const offline = signal(false); // last fetch failed at the network level (or timed out)
/** No snapshot at all (none cached) and the last answer was an error: say so instead of "Waiting for data…". */
export const firstLoadFailed = computed(() => snapshot.value === null && snapshotError.value !== null);
export const skewMs = signal(0);
export const serverNow = signal(Date.now());
/** Deer Valley's sold-out dates in force: the watch's fresh read of the banner, else config (shared/observe.ts). */
export const dvSoldOut = computed(() => soldOutInForce(snapshot.value?.dvSoldOut, serverNow.value));

let etag: string | null = null;
let lastAt = 0;
let inflight = false;

function readCache(): Snapshot | null {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    const parsed = raw ? (JSON.parse(raw) as Snapshot) : null;
    return parsed?.v === 1 ? parsed : null;
  } catch {
    return null;
  }
}

function writeCache(snap: Snapshot): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(snap));
  } catch {
    // Quota or private mode: first paint just waits for the network.
  }
}

/** Updates the server clock from a response's Date header. Every API store calls this. */
export function noteServerDate(res: Response): void {
  const serverMs = isoToMs(res.headers.get('Date'));
  if (serverMs !== null) skewMs.value = serverMs - Date.now();
  tickNow();
}

function tickNow(): void {
  serverNow.value = Date.now() + skewMs.value;
}

async function refresh(): Promise<void> {
  if (inflight) return;
  inflight = true;
  lastAt = Date.now();
  // A stalled connection would hold `inflight` (and every later refresh) until the browser gave up: abort it after
  // FETCH_TIMEOUT_MS, which reads as offline, and the next tick or focus retries. setTimeout, not
  // AbortSignal.timeout(), so Playwright's clock drives it.
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), FETCH_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch('/api/snapshot', { cache: 'no-cache', signal: ac.signal });
  } catch {
    clearTimeout(timer);
    offline.value = true;
    inflight = false;
    return;
  }
  offline.value = false;
  try {
    noteServerDate(res);
    noteBuildHeader(res); // X-Build differs after a redeploy: reload rules in build-guard.ts
    if (!res.ok) {
      snapshotError.value = `HTTP ${res.status}`;
      return;
    }
    const tag = res.headers.get('ETag');
    if (tag && tag === etag && server.value) {
      void res.body?.cancel();
      snapshotError.value = null;
      return;
    }
    const body = (await res.json()) as Snapshot;
    if (body?.v !== 1) throw new Error('unexpected payload');
    etag = tag;
    server.value = body;
    snapshotError.value = null;
    writeCache(body);
  } catch (err) {
    if (ac.signal.aborted)
      offline.value = true; // the body stalled past the timeout
    else snapshotError.value = err instanceof Error ? err.message : 'bad snapshot';
  } finally {
    clearTimeout(timer);
    inflight = false;
  }
}

const visible = () => document.visibilityState === 'visible';

/** The first load, retried after FIRST_RETRY_MS while it fails with an HTTP or payload error and nothing is cached
 * (`firstLoadFailed`), so a Worker blip at startup does not leave "No data" up for a whole poll period. */
async function firstLoad(attempt = 0): Promise<void> {
  await refresh();
  const wait = FIRST_RETRY_MS[attempt];
  if (wait === undefined || !firstLoadFailed.peek()) return;
  setTimeout(() => {
    if (firstLoadFailed.peek()) void firstLoad(attempt + 1);
  }, wait);
}

/** Starts polling; `periodMs` is read on every tick (120 s, or 60 s on the wall). Call once. */
export function startSnapshot(periodMs: () => number): void {
  const soon = () => {
    if (visible() && Date.now() - lastAt >= FOCUS_GAP_MS) void refresh();
  };
  setInterval(() => {
    tickNow();
    if (visible() && Date.now() - lastAt >= periodMs()) void refresh();
  }, TICK_MS);
  document.addEventListener('visibilitychange', soon);
  addEventListener('focus', soon);
  // Signal back (out of a canyon, airplane mode off): refresh now instead of on the next 2-min tick. Signal lost:
  // say so now, not at the next failed poll up to 2 min later.
  addEventListener('online', () => {
    if (visible()) void refresh();
  });
  addEventListener('offline', () => {
    offline.value = true;
  });
  void firstLoad();
  startMtnPowder(server, () => Date.now() + skewMs.peek());
}
