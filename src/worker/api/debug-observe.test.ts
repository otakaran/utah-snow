import { createExecutionContext, waitOnExecutionContext } from 'cloudflare:test';
import { env } from 'cloudflare:workers';
import { beforeEach, describe, expect, it } from 'vitest';
import { DAY, isoUtc } from '../../shared/time.ts';
import type { Snapshot } from '../../shared/types.ts';
import worker from '../index.ts';
import { clearStore, migrate } from '../store/test-db.ts';
import { makeDebugObserve } from './debug-observe.ts';

const KEY = 'test-probe-key';
const testEnv = { ...env, PROBE_KEY: KEY };
const NOW = Date.parse('2026-12-09T15:17:00Z');
const URL_OBS = 'https://utah.otakar.dev/api/debug/observe';
const SUMMIT = { id: 'Yblyfl97Mhc', title: 'Summit Express Lift Line' };
const MAJESTIC = { id: 'Y4jUF38n3gM', title: 'Majestic Uphill' };

const post = (body: unknown, key: string | null = KEY) =>
  new Request(URL_OBS, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(key ? { 'X-Probe-Key': key } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
const observe = (req: Request, at = NOW) => makeDebugObserve(() => at)(req, testEnv);
async function via(req: Request, e: Env = testEnv): Promise<Response> {
  const ctx = createExecutionContext();
  const res = await worker.fetch(req, e, ctx);
  await waitOnExecutionContext(ctx);
  return res;
}
async function row(id: string): Promise<unknown> {
  const r = await env.DB.prepare('SELECT payload FROM source_state WHERE source_id = ?1').bind(id).first<{
    payload: string;
  }>();
  return r ? JSON.parse(r.payload) : null;
}

beforeEach(async () => {
  await migrate(env.DB);
  await clearStore(env.DB);
  await caches.default.delete(new Request('https://utah.otakar.dev/api/snapshot?b=dev'));
});

describe('POST /api/debug/observe', () => {
  it('404 like an unknown route with no key, a wrong key, or no secret set; stores nothing', async () => {
    const body = { v: 1, dvSoldOut: [] };
    for (const res of [
      await via(post(body, null)),
      await via(post(body, 'wrong-key')),
      await via(post(body), { ...env, PROBE_KEY: '' }),
    ]) {
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: 'not-found' });
    }
    expect(await row('obs:dv-sold-out')).toBeNull();
  });

  it('422 for a body over 16 KB or any invalid field; nothing is stored', async () => {
    const big = JSON.stringify({ v: 1, watch: { pad: 'x'.repeat(17_000) } });
    const tooBig = await observe(post(big));
    expect(tooBig.status).toBe(422);
    expect(await tooBig.json()).toMatchObject({ code: 'too-large' });
    const bad = await observe(post({ v: 1, dvSoldOut: [], yt: { solitude: [{ id: 'nope', title: 'x' }] } }));
    expect(bad.status).toBe(422);
    expect(await bad.json()).toMatchObject({ error: 'validation', code: 'observation' });
    expect((await observe(post('{not json'))).status).toBe(422);
    expect(await row('obs:dv-sold-out')).toBeNull();
  });

  it('stores each field it is given; yt merges per resort and absent fields keep their rows', async () => {
    const first = await via(post({ v: 1, yt: { solitude: [SUMMIT] }, dvSoldOut: ['2026-12-29..2026-12-31'] }));
    expect(first.status).toBe(200);
    expect(first.headers.get('Cache-Control')).toBe('no-store');
    const later = NOW + DAY;
    const res = await observe(post({ v: 1, yt: { brighton: [MAJESTIC] }, watch: { Solitude: 'healed' } }), later);
    expect(await res.json()).toEqual({ ok: true, stored: ['obs:yt', 'obs:watch'] });
    const yt = (await row('obs:yt')) as Record<string, { observedAt: string; videos: unknown[] }>;
    expect(yt.solitude?.videos).toEqual([SUMMIT]); // kept from the first post, with its own stamp
    expect(yt.brighton).toEqual({ observedAt: isoUtc(later), videos: [MAJESTIC] });
    expect(await row('obs:dv-sold-out')).toMatchObject({ spans: ['2026-12-29..2026-12-31'] });
    expect(await row('obs:watch')).toEqual({ observedAt: isoUtc(later), sites: { Solitude: 'healed' } });
  });

  it('the snapshot serves dvSoldOut and neither it nor health lists obs rows as sources', async () => {
    await observe(post({ v: 1, dvSoldOut: [], watch: { Alta: 'ok' } }));
    const snap = (await (await via(new Request('https://utah.otakar.dev/api/snapshot'))).json()) as Snapshot;
    expect(snap.dvSoldOut).toEqual({ observedAt: isoUtc(NOW), spans: [] });
    expect(snap.sources).toEqual([]);
    expect(snap.generatedAt).toBe(isoUtc(0)); // the post is not data: a dead cron still looks old
    const health = (await (await via(new Request('https://utah.otakar.dev/api/health'))).json()) as {
      sources: unknown[];
    };
    expect(health.sources).toEqual([]);
  });
});
