// Contract tests of /api/health `sustained` and `watch` (health/sustained.ts, health/watch.ts) through the route.
import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { CPU_SUSPECT_TTL_MS } from '../../../../config/schedule.ts';
import { DAY, HOUR, isoUtc, MIN } from '../../../shared/time.ts';
import worker from '../../index.ts';
import { cronLastStmt } from '../../store/source-state.ts';
import { clearStore, migrate } from '../../store/test-db.ts';

interface Body {
  ok: boolean;
  sustained: boolean;
  failures: string[];
  warnings: string[];
  watch: unknown;
}

const NOW = Date.now();

async function health(): Promise<Body> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(new Request('https://utah.otakar.dev/api/health?strict=1'), env, ctx);
  await waitOnExecutionContext(ctx);
  return (await res.json()) as Body;
}
const tickAt = (startedAt: number) =>
  cronLastStmt(env.DB, { slot: 0, startedAt, jobs: [], deferred: [], suspects: [] }).run();
const putRow = (id: string, payload: unknown, okAt: number | null, status = 'ok', error: string | null = null) =>
  env.DB.prepare(
    'INSERT OR REPLACE INTO source_state (source_id, payload, fetched_at, ok_at, status, error, fail_count) VALUES (?1, ?2, ?3, ?4, ?5, ?6, 1)',
  )
    .bind(id, JSON.stringify(payload), NOW, okAt, status, error)
    .run();

beforeEach(async () => {
  await migrate(env.DB);
  await clearStore(env.DB);
});

describe('/api/health sustained', () => {
  it('cron-stale: sustained with no tick ever, or a tick over 60 min old; not at 20 min', async () => {
    expect(await health()).toMatchObject({ failures: ['cron-stale'], sustained: true });
    await tickAt(NOW - 20 * MIN);
    expect(await health()).toMatchObject({ failures: ['cron-stale'], sustained: false });
    await tickAt(NOW - 61 * MIN);
    expect(await health()).toMatchObject({ failures: ['cron-stale'], sustained: true });
    await tickAt(NOW);
    expect(await health()).toMatchObject({ ok: true, failures: [], sustained: false });
  });

  it('a red critical row: sustained once its last success is over a day old, or when it never succeeded', async () => {
    await tickAt(NOW);
    const parse = 'ValidationError: snowbird: no lifts';
    await putRow('resort:snowbird', {}, NOW - 7 * HOUR, 'error', parse);
    expect(await health()).toMatchObject({ failures: ['red:resort:snowbird'], sustained: false });
    await putRow('resort:snowbird', {}, NOW - DAY - MIN, 'error', parse);
    expect(await health()).toMatchObject({ failures: ['red:resort:snowbird'], sustained: true });
    await putRow('resort:snowbird', null, null, 'error', parse);
    expect(await health()).toMatchObject({ failures: ['red:resort:snowbird'], sustained: true });
  });

  it('a cpu-suspect failure (3 flags in 15 min) is not sustained; moved NWS points are at once', async () => {
    await tickAt(NOW);
    await env.DB.prepare('INSERT INTO counters (key, value, expires_at) VALUES (?1, 3, ?2)')
      .bind('cpu-suspect:roads:2026-12-09', NOW + CPU_SUSPECT_TTL_MS)
      .run();
    expect(await health()).toMatchObject({ failures: ['cpu-suspect:roads'], sustained: false });
    await env.DB.prepare('DELETE FROM counters').run();
    await putRow('nws:points', { changes: [{ id: 'alta:base', field: 'grid' }] }, NOW);
    expect(await health()).toMatchObject({ failures: ['nws-points:1'], sustained: true });
  });

  it('frozen travel signs: a failure past 6 h, sustained past a day', async () => {
    await tickAt(NOW);
    const roads = (ageMin: number) => ({ mode: 'keyless', signsAt: isoUtc(NOW - ageMin * MIN) });
    await putRow('udot:roads', roads(7 * 60), NOW);
    expect(await health()).toMatchObject({ failures: ['udot-signs:420m'], sustained: false });
    await putRow('udot:roads', roads(1441), NOW);
    expect(await health()).toMatchObject({ failures: ['udot-signs:1441m'], sustained: true });
  });
});

describe('/api/health watch', () => {
  it('null before the first report; needs-code sites and a stale report are warnings that never fail strict', async () => {
    await tickAt(NOW);
    expect(await health()).toMatchObject({ watch: null, warnings: [] });
    const sites = { Alta: 'ok', Solitude: 'healed', 'Deer Valley': 'needs-code' };
    await putRow('obs:watch', { observedAt: isoUtc(NOW - HOUR), sites }, NOW);
    expect(await health()).toMatchObject({
      ok: true,
      sustained: false,
      warnings: ['watch:Deer Valley'],
      watch: { at: isoUtc(NOW - HOUR), sites },
    });
    await putRow('obs:watch', { observedAt: isoUtc(NOW - 4 * DAY), sites: { Alta: 'ok' } }, NOW - 4 * DAY);
    expect(await health()).toMatchObject({ ok: true, warnings: ['watch:stale'] });
  });
});
