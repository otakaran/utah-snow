// Wall test helpers (wall.spec.ts, wall-cells.spec.ts): the page clock installed (not fixed) so rotation can be
// fast-forwarded, every /api Date header pinned to the same instant (the app's clock is the server's), an /api/cams
// patcher and the cam ids of one kind of wall cell.
import type { Page } from '@playwright/test';

export const DAY = '2027-01-05T19:00:00Z'; // 12:00 MST, a Tuesday
export const NIGHT = '2027-01-06T02:00:00Z'; // 19:00 MST

interface WallAt {
  /** Stamps /api/snapshot X-Build. */
  build?: string;
  /** Rewrites the /api/snapshot body (one handler for the Date pin and the body: the last registered one wins). */
  snapshot?: (body: { forecast: Record<string, { data: unknown }> }) => void;
}

/** Installs the page clock at `iso`, pins the API Date header to it and optionally patches /api/snapshot. */
export async function wallAt(page: Page, iso: string, opts: WallAt = {}): Promise<void> {
  const ms = Date.parse(iso);
  await page.clock.install({ time: ms });
  await page.route('**/api/**', async (route) => {
    const res = await route.fetch();
    const headers: Record<string, string> = { ...res.headers(), date: new Date(ms).toUTCString() };
    const snap = new URL(route.request().url()).pathname === '/api/snapshot';
    if (opts.build && snap) headers['x-build'] = opts.build;
    if (!opts.snapshot || !snap || res.status() !== 200) return route.fulfill({ response: res, headers });
    const body = await res.json();
    opts.snapshot(body);
    delete headers['content-length'];
    delete headers['content-encoding'];
    await route.fulfill({ response: res, headers, body: JSON.stringify(body) });
  });
}

export interface CamRow {
  id: string;
  [k: string]: unknown;
}

/** Serves /api/cams with `patch` applied to each cam row (register after wallAt: the last route wins). */
export async function patchCams(page: Page, patch: (c: CamRow) => CamRow): Promise<void> {
  await page.route(
    (url) => url.pathname === '/api/cams',
    async (route) => {
      const res = await route.fetch();
      const body = (await res.json()) as { cams: CamRow[] };
      body.cams = body.cams.map(patch);
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    },
  );
}

/** The data-cam ids of the wall cells in `slot` (pinned, rotating, featured, stake, road), in grid order. */
export const camsOf = (page: Page, slot: string) =>
  page
    .locator(`[data-testid="wall-tile"][data-slot="${slot}"] [data-cam]`)
    .evaluateAll((els) => els.map((el) => el.getAttribute('data-cam')));
