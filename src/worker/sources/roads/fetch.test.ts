import { describe, expect, it } from 'vitest';
import type { RoadStatus, UdotRoadsState } from '../../../shared/types.ts';
import { createFetchx } from '../../lib/fetchx.ts';
import keyedJson from '../fixtures/roads/20261208-keyed.json?raw';
import type { FetchCtx } from '../types.ts';
import { fetchRoads, roadsBudget } from './fetch.ts';
import { parseRoads } from './parse.ts';
import type { RoadsRaw } from './raw.ts';

const KEY = 'test-key-0123456789abcdef01234567'; // fake, 32 chars like the real one
const ctxOf = (fetch: FetchCtx['fetch'], slot: number, keyed: boolean): FetchCtx => ({
  fetch,
  now: 0,
  slot,
  morning: false,
  keyed: { yt: false, udot: keyed },
  secrets: keyed ? { udot: KEY } : {},
  prev: {},
});
const ok = (url: string, data: unknown) => ({
  status: 200,
  url,
  headers: new Headers(),
  data,
  bytes: 0,
  blocked: false,
});
const LIST_PAGE = { recordsTotal: 500, recordsFiltered: 500, data: [] }; // makes fetchPages fetch every page

describe('roads fetch plan', () => {
  it('maxSubrequests equals the documented worst case and the calls fetch() makes', async () => {
    const budget = (slot: number, keyed: boolean) => roadsBudget(ctxOf(null as never, slot, keyed));
    expect([0, 1, 2, 4, 6, 8, 10].map((s) => budget(s, false))).toEqual([16, 13, 20, 16, 20, 16, 20]);
    expect([0, 1, 2, 8].map((s) => budget(s, true))).toEqual([19, 19, 19, 19]); // 11 + every keyless fallback
    for (const [slot, keyed] of [
      [0, false],
      [2, false],
      [2, true],
    ] as const) {
      let calls = 0;
      const fetch = (async (url: string) => {
        calls++;
        if (url.includes('/api/v2/'))
          throw Object.assign(new Error(`HTTP 401 ${url}`), { name: 'HttpError', status: 401 });
        return ok(url, url.includes('/List/') ? LIST_PAGE : []);
      }) as unknown as FetchCtx['fetch'];
      const raw = await fetchRoads(ctxOf(fetch, slot, keyed));
      expect([slot, keyed, calls]).toEqual([slot, keyed, budget(slot, keyed)]);
      if (keyed) expect(Object.values(raw.fallback ?? {})).toEqual(['401', '401', '401', '401']);
      expect(JSON.stringify(raw.errors)).not.toContain(KEY);
    }
  });

  it('keyed: a bad key (HTTP 400) falls every list back to keyless; no error string carries the key', async () => {
    const body = JSON.parse(keyedJson) as RoadsRaw;
    const fetchImpl = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/api/v2/'))
        return new Response('<Error><Message>Invalid Key</Message></Error>', { status: 400 });
      if (url.includes('/List/GetData/MountainPasses')) return Response.json(LIST_PAGE);
      return Response.json([]);
    };
    const raw = await fetchRoads(ctxOf(createFetchx({ fetchImpl }), 1, true));
    expect(raw.fallback).toEqual({ roadconditions: '400', mountainpasses: '400', messagesigns: '400', event: '400' });
    expect(raw.errors['api:messagesigns']).toMatch(/^HttpError: HTTP 400 https:\/\/www\.udottraffic.*key=\*\*\*/);
    expect(raw.passes).toEqual([LIST_PAGE]); // the keyless page stands in
    const out = parseRoads(raw, { now: Date.parse('2026-12-08T03:44:00Z'), prev: {} });
    expect(out.rows['udot:roads']).toMatchObject({ mode: 'keyed-fallback', reason: 'all 400' });
    expect(JSON.stringify([raw.errors, out.rows])).not.toContain(KEY);

    // Only the sign list fails: it alone falls back, the others stay keyed.
    const one = (async (url: string) => {
      if (url.includes('/messagesigns?'))
        throw Object.assign(new Error('HTTP 429'), { name: 'HttpError', status: 429 });
      const ep = /\/api\/v2\/get\/(\w+)/.exec(url)?.[1];
      const keyed = { roadconditions: body.conditions?.[0], mountainpasses: body.passes?.[0], event: body.events };
      return ok(url, ep ? keyed[ep as keyof typeof keyed] : url.includes('/List/') ? LIST_PAGE : []);
    }) as unknown as FetchCtx['fetch'];
    const mixed = await fetchRoads(ctxOf(one, 2, true));
    expect(mixed.fallback).toEqual({ messagesigns: '429' });
    expect([mixed.conditions, mixed.signs?.length, mixed.traffic]).toEqual([body.conditions, 3, null]);
    const state = parseRoads(mixed, { now: 0, prev: {} }).rows['udot:roads'] as UdotRoadsState;
    expect([state.mode, state.reason]).toEqual(['keyed-fallback', 'messagesigns 429']);
  });

  it('keyed: a valid but partial list lacking a configured roadway or pass falls back; partial signs are carried', async () => {
    const body = JSON.parse(keyedJson) as RoadsRaw;
    const twenty = (list: unknown[] | null) => ((list?.[0] ?? []) as unknown[]).slice(0, 2); // a truncated answer
    const keyed = { roadconditions: twenty(body.conditions), mountainpasses: twenty(body.passes), event: body.events };
    const fetch = (async (url: string) => {
      const ep = /\/api\/v2\/get\/(\w+)/.exec(url)?.[1];
      if (ep === 'messagesigns') return ok(url, ((body.signs?.[0] ?? []) as unknown[]).slice(0, 8)); // 2 configured
      return ok(url, ep ? keyed[ep as keyof typeof keyed] : url.includes('/List/') ? LIST_PAGE : []);
    }) as unknown as FetchCtx['fetch'];
    const raw = await fetchRoads(ctxOf(fetch, 2, true));
    expect(raw.fallback).toEqual({ roadconditions: 'partial', mountainpasses: 'partial' });
    const rows = parseRoads(raw, { now: Date.parse('2026-12-08T03:44:00Z'), prev: {} }).rows;
    expect(rows['udot:roads']).toMatchObject({ mode: 'keyed-fallback', signsMissing: 15, signsSeenAt: null });
    const parleys = rows['roads:parleys'] as RoadStatus; // 6032 and 3395 fresh, the rest carried (none: no prev)
    expect(parleys.signs.map((s) => s.id)).toEqual(['6032', '3395']);
  });

  it('keyless: a 403 from /List/GetData skips the other List calls; rows come from WP and note it', async () => {
    const urls: string[] = [];
    const fetch = (async (url: string) => {
      urls.push(url);
      if (url.includes('/List/')) throw Object.assign(new Error(`HTTP 403 ${url}`), { name: 'HttpError', status: 403 });
      return ok(url, []);
    }) as unknown as FetchCtx['fetch'];
    const raw = await fetchRoads(ctxOf(fetch, 2, false));
    expect(urls.filter((u) => u.includes('/List/'))).toHaveLength(1); // no pages, sign or traffic searches
    expect(urls).toHaveLength(8); // WP 3 + List 1 + Snowbird 3 + Brighton 1
    expect([raw.conditions, raw.passes, raw.signs, raw.traffic]).toEqual([null, null, null, null]);
    const rows = parseRoads(raw, { now: Date.parse('2026-10-12T17:00:00Z'), prev: {} }).rows as Record<
      string,
      RoadStatus
    >;
    expect(Object.keys(rows)).toHaveLength(5); // 4 corridors + udot:roads
    for (const r of Object.values(rows).filter((r) => 'corridor' in r)) {
      expect(r.state).toBe('open');
      expect(r.crossChecks[0]).toEqual({
        source: 'UDOT list',
        raw: 'unavailable (HTTP 403); WP posts only',
        state: 'unknown',
      });
    }
  });
});
