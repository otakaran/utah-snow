import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { CPU_SUSPECT_TTL_MS, CRON_STALE_MIN } from '../../../config/schedule.ts';
import { DAY, isoUtc, MIN } from '../../shared/time.ts';
import { runTick } from '../cron/dispatcher.ts';
import worker from '../index.ts';
import { staleAfterMin } from '../sources/index.ts';
import { ytUnitsKey } from '../store/counters.ts';
import { cronLastStmt } from '../store/source-state.ts';
import { clearStore, migrate } from '../store/test-db.ts';

async function get(path: string): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request(`https://utah.otakar.dev${path}`), env, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}

beforeEach(async () => {
  await migrate(env.DB);
  await clearStore(env.DB);
});

describe('/api/health', () => {
  it('sends the global API headers and the documented shape', async () => {
    const res = await get('/api/health');
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Build')).toBe('dev');
    expect(res.headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(res.headers.get('X-Robots-Tag')).toBe('noindex, nofollow');
    expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Access-Control-Allow-Origin')).toBeNull();
    const body = (await res.json()) as Record<string, unknown>;
    expect(Object.keys(body)).toEqual(
      expect.arrayContaining(['ok', 'version', 'generatedAt', 'cron', 'sources', 'youtube', 'cams', 'quotas']),
    );
    expect(body.sources).toEqual([]);
    expect(body.cron).toEqual({ lastTickAt: null, lastSlot: null, jobs: [], deferred: [] });
  });

  it('strict=1 is 503 before any cron tick and 200 after one', async () => {
    expect((await get('/api/health?strict=1')).status).toBe(503);
    await runTick(env, Date.now(), { sources: [] });
    const res = await get('/api/health?strict=1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; cron: { lastTickAt: string | null } };
    expect(body.ok).toBe(true);
    expect(body.cron.lastTickAt).not.toBeNull();
  });

  it('strict: cron-stale once the tick ages past CRON_STALE_MIN; a critical row goes red by age; obs stays amber', async () => {
    const now = Date.now();
    const tick = (startedAt: number) =>
      cronLastStmt(env.DB, { slot: 0, startedAt, jobs: [], deferred: [], suspects: [] }).run();
    await tick(now - (CRON_STALE_MIN - 1) * MIN);
    expect((await get('/api/health?strict=1')).status).toBe(200);
    await tick(now - (CRON_STALE_MIN + 1) * MIN);
    const stale = await get('/api/health?strict=1');
    expect(stale.status).toBe(503);
    expect(((await stale.json()) as { failures: string[] }).failures).toEqual(['cron-stale']);

    await tick(now);
    const s = staleAfterMin('resort:alta');
    const put = env.DB.prepare(
      "INSERT OR REPLACE INTO source_state (source_id, payload, fetched_at, ok_at, status, error, fail_count) VALUES ('resort:alta', '{}', ?1, ?2, 'ok', NULL, 0)",
    );
    await put.bind(now, now - (2 * s - 1) * MIN).run();
    expect((await get('/api/health?strict=1')).status).toBe(200);
    await put.bind(now, now - (2 * s + 1) * MIN).run();
    const red = await get('/api/health?strict=1');
    expect(red.status).toBe(503);
    expect(((await red.json()) as { failures: string[] }).failures).toEqual(['red:resort:alta']);

    await put.bind(now, now).run();
    await env.DB.prepare(
      "INSERT OR REPLACE INTO source_state (source_id, payload, fetched_at, ok_at, status, error, fail_count) VALUES ('obs', '{}', ?1, ?2, 'error', 'ValidationError: nws-obs: no station reported in the last 3 h', 156)",
    )
      .bind(now, now - 3 * DAY)
      .run();
    const res = await get('/api/health?strict=1');
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      failures: string[];
      sources: { id: string; badge: string; failCount: number }[];
    };
    expect(body.failures).toEqual([]);
    expect(body.sources.find((x) => x.id === 'obs')).toMatchObject({ badge: 'amber', failCount: 156 });
  });

  it('strict ignores blocked MtnPowder rows (browser fallback) but not other red critical rows', async () => {
    const now = Date.now();
    const put = env.DB.prepare(
      'INSERT INTO source_state (source_id, fetched_at, ok_at, status, fail_count) VALUES (?1, ?2, NULL, ?3, 3)',
    );
    await env.DB.batch([put.bind('resort:solitude', now, 'blocked'), put.bind('resort:deer-valley', now, 'blocked')]);
    await runTick(env, now, { sources: [] });
    expect((await get('/api/health?strict=1')).status).toBe(200);
    await put.bind('resort:brighton', now, 'blocked').run();
    const res = await get('/api/health?strict=1');
    expect(res.status).toBe(503);
    expect(((await res.json()) as { failures: string[] }).failures).toEqual(['red:resort:brighton']);
  });

  it('cams from cams:status, youtube from yt:state + units, nws:points changes fail strict', async () => {
    const now = Date.now();
    const ago = (min: number) => isoUtc(now - min * 60_000);
    const cams = {
      'alta-superior': { online: true, asOf: ago(10), checkedAt: ago(1) }, // ok
      'alta-wildcat': { online: false, asOf: ago(10), checkedAt: ago(1) }, // offline
      'snowbird-peruvian-gulch': { online: true, asOf: null, checkedAt: ago(1) }, // live (HDRelay snapshot)
      'brighton-snowstake-skiutah': { online: true, asOf: ago(5), hidden: true, checkedAt: ago(1) }, // stale
      'alta-collins': { online: null, asOf: ago(120), checkedAt: ago(1) }, // stale
      'alta-high-rustler': { online: true, asOf: ago(50), checkedAt: ago(49) }, // ok: fresh at its hourly probe
    };
    const yt = { v: 1, mode: 'api', unmapped: [{ videoId: 'a' }, { videoId: 'b' }] };
    const points = { checkedAt: ago(60), points: [], changes: [{ id: 'alta:base', field: 'grid' }], failed: [] };
    const put = env.DB.prepare(
      'INSERT INTO source_state (source_id, payload, fetched_at, ok_at, status, fail_count) VALUES (?1, ?2, ?3, ?3, ?4, 0)',
    );
    await env.DB.batch([
      put.bind('cams:status', JSON.stringify(cams), now, 'ok'),
      put.bind('yt:state', JSON.stringify(yt), now, 'ok'),
      put.bind('nws:points', JSON.stringify(points), now, 'ok'),
      env.DB.prepare('INSERT INTO counters (key, value, expires_at) VALUES (?1, 1200, ?2)').bind(
        ytUnitsKey(now),
        now + 9e6,
      ),
    ]);
    await runTick(env, now, { sources: [] });
    const body = (await (await get('/api/health')).json()) as Record<string, unknown>;
    expect(body.cams).toEqual({ total: 6, live: 1, ok: 2, stale: 2, offline: 1 });
    expect(body.youtube).toEqual({ mode: 'api', unitsToday: 1200, unmapped: 2, anomaly: true });
    expect(body.failures).toEqual(['nws-points:1']);
  });

  it('a job flagged cpu-suspect once or twice in 24 h is a warning; three times fails strict', async () => {
    const now = Date.now();
    await runTick(env, now, { sources: [] });
    const flag = (job: string, n: number, writtenAt = now) =>
      env.DB.prepare('INSERT INTO counters (key, value, expires_at) VALUES (?1, ?2, ?3)')
        .bind(`cpu-suspect:${job}:2026-11-12`, n, writtenAt + CPU_SUSPECT_TTL_MS)
        .run();
    // 2026-11-12: one slot-0 tick wrote nothing, and strict health failed for a day with every row green
    await Promise.all([flag('roads', 1), flag('nws-grid:alta:base', 2), flag('stake-alta', 9, now - 2 * DAY)]);
    const once = await get('/api/health?strict=1');
    expect(once.status).toBe(200);
    expect(await once.json()).toMatchObject({
      ok: true,
      failures: [],
      warnings: ['cpu-suspect:nws-grid:alta:base x2', 'cpu-suspect:roads'],
    });
    await flag('resort:brighton', 3);
    const repeat = await get('/api/health?strict=1');
    expect(repeat.status).toBe(503);
    expect(((await repeat.json()) as { failures: string[] }).failures).toEqual(['cpu-suspect:resort:brighton']);
  });

  it('a red row from an upstream timeout is a warning within UPSTREAM_GRACE_MIN, then a failure; parse errors fail', async () => {
    // 2026-11-21: Snowbird's API timed out for about 4 h and recovered; strict failed and opened an issue
    const now = Date.now();
    await runTick(env, now, { sources: [] });
    const put = env.DB.prepare(
      "INSERT OR REPLACE INTO source_state (source_id, payload, fetched_at, ok_at, status, error, fail_count) VALUES ('resort:snowbird', '{}', ?1, ?2, 'error', ?3, 13)",
    );
    const timeout = 'TimeoutError: The operation was aborted due to timeout';
    await put.bind(now, now - 264 * MIN, timeout).run();
    const grace = await get('/api/health?strict=1');
    expect(grace.status).toBe(200);
    const body = (await grace.json()) as { ok: boolean; failures: string[]; warnings: string[]; sources: unknown[] };
    expect(body).toMatchObject({ ok: true, failures: [], warnings: ['upstream:resort:snowbird'] });
    expect(body.sources).toEqual([expect.objectContaining({ id: 'resort:snowbird', badge: 'red' })]);

    await put.bind(now, now - 7 * 60 * MIN, timeout).run();
    const late = await get('/api/health?strict=1');
    expect(late.status).toBe(503);
    expect(((await late.json()) as { failures: string[] }).failures).toEqual(['red:resort:snowbird']);

    await put.bind(now, now - 30 * MIN, 'ValidationError: snowbird: no lifts').run();
    const parse = await get('/api/health?strict=1');
    expect(parse.status).toBe(503);
    expect(((await parse.json()) as { failures: string[] }).failures).toEqual(['red:resort:snowbird']);
  });

  it('udot: the roads run mode shows; a key fallback warns, travel signs frozen past 6 h fail strict', async () => {
    // Nov 2026: the signs sat frozen for a month while every roads row stayed green
    const now = Date.now();
    await runTick(env, now, { sources: [] });
    const put = env.DB.prepare(
      "INSERT OR REPLACE INTO source_state (source_id, payload, fetched_at, ok_at, status, fail_count) VALUES ('udot:roads', ?1, ?2, ?2, 'ok', 0)",
    );
    const state = (signsAgeMin: number) =>
      JSON.stringify({ mode: 'keyed-fallback', reason: 'messagesigns 400', signsAt: isoUtc(now - signsAgeMin * MIN) });
    await put.bind(state(8), now).run();
    const fresh = await get('/api/health?strict=1');
    expect(fresh.status).toBe(200);
    expect(await fresh.json()).toMatchObject({
      warnings: ['udot:keyed-fallback(messagesigns 400)'],
      udot: { mode: 'keyed-fallback', reason: 'messagesigns 400', signsAgeMin: 8, ranAt: isoUtc(now) },
    });
    await put.bind(state(30 * 24 * 60), now).run();
    const frozen = await get('/api/health?strict=1');
    expect(frozen.status).toBe(503);
    expect(((await frozen.json()) as { failures: string[] }).failures).toEqual(['udot-signs:43200m']);
  });

  it('unknown routes: /api 404 and 405 are no-store JSON, other paths 404 text/plain', async () => {
    const missing = await get('/api/nope');
    expect(missing.status).toBe(404);
    expect(missing.headers.get('Cache-Control')).toBe('no-store');
    expect(await missing.json()).toEqual({ error: 'not-found' });
    const ctx = createExecutionContext();
    const post = await worker.fetch(new Request('https://utah.otakar.dev/api/health', { method: 'POST' }), env, ctx);
    expect(post.status).toBe(405);
    const asset = await get('/assets/gone-123.js');
    expect(asset.status).toBe(404);
    expect(asset.headers.get('Content-Type')).toMatch(/^text\/plain/);
    expect(asset.headers.get('Cache-Control')).toBe('no-store');
  });
});
