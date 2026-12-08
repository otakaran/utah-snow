// The pick's wording and explanations (review pick#00-#13): text and actions only, the scores are unchanged.
import { describe, expect, it } from 'vitest';
import { LIFT_RESERVATION } from '../../../config/ikon.ts';
import { formatClock, formatClockRel, HOUR, isoUtc } from '../time.ts';
import type { PickResult, ResortId } from '../types.ts';
import { pick, pickTomorrow } from './index.ts';
import { dayLine } from './reasons.ts';
import { all, EVA, OTAKAR, type Scenario, scenario } from './test-snap.ts';

const run = (date: string, s: Scenario = {}): PickResult => pick(scenario(`${date} 06:30`, s));
const entry = (res: PickResult, r: ResortId) => res.ranked.find((x) => x.resort === r);
const net = (res: PickResult, r: ResortId) => entry(res, r)?.net ?? Number.NaN;
const why = (res: PickResult, r: ResortId) => [
  ...(entry(res, r)?.reasons ?? []),
  ...(res.excluded.find((x) => x.resort === r)?.reasons ?? []),
];
const labels = (res: PickResult | null) => res?.actions.map((a) => a.label) ?? [];
const ANA = { id: 'a', name: 'Ana', mode: 'board' as const };

describe('the pick says what it spends and why it wins', () => {
  it('pick#00: a good day below the crew save-threshold spends a day, no rest-day banner', () => {
    const people = [OTAKAR, { ...EVA, used: { alta: 6 } }, ANA];
    const res = pick(scenario('2027-01-09 07:00', { people, o: { alta: 20, snowbird: 12, solitude: 8 } }));
    expect(res.pick).toBe('snowbird');
    expect(res.lowValue).toBe(false);
    const lines = why(res, 'snowbird');
    expect(
      lines.some((s) => s.startsWith('Spends 1 Alta/Snowbird day below its save-threshold (crew min 1 → 0)')),
    ).toBe(true);
    expect(lines.some((s) => s.startsWith('Saving'))).toBe(false);
  });

  it('pick#00: the rest-day banner stays for a quiet capped pick', () => {
    const res = run('2027-01-05', { o: all(1), roads: { bcc: 'interlodge' } });
    expect(res.tier).toBe('quiet');
    expect(entry(res, res.pick ?? 'alta')?.cls).toBe(2);
    expect(res.lowValue).toBe(true);
  });

  it('pick#02: a tie-band pick below the top net says why it wins', () => {
    const res = run('2026-12-27', { o: { solitude: 2.5, brighton: 3 } });
    expect(res.pick).toBe('solitude');
    expect(net(res, 'brighton')).toBeGreaterThan(net(res, 'solitude'));
    expect(why(res, 'solitude')).toContain('Brighton scores 0.2 more, but within 0.5 a day with no cap cost wins');
  });

  it('pick#03: an excluded resort with more snow says why it is out, and keeps its snow (pick#14)', () => {
    const people = [OTAKAR, { ...EVA, mode: 'board' as const }];
    const res = run('2027-01-06', { people, o: all(6, { alta: 16, snowbird: 12 }) });
    expect(why(res, 'snowbird')).toContain('Alta (16″) is out: Eva snowboards – Alta is skiers-only');
    expect(res.excluded.find((x) => x.resort === 'alta')).toMatchObject({
      codes: ['skiers-only'],
      fresh: { source: 'report', overnightIn: 16 },
    });
  });
});

describe('Deer Valley reservations', () => {
  it('pick#04: nudges a booking when DV beats the pick by more than tieEps with one', () => {
    const t = pickTomorrow(scenario('2027-01-05 19:00', { tonight: { 'deer-valley': 16 }, bookings: [] }));
    expect(t?.pick).not.toBe('deer-valley');
    expect(t?.actions).toContainEqual({
      label: 'Book Deer Valley Ikon reservation',
      url: LIFT_RESERVATION['deer-valley'].book,
    });
    expect(t?.ranked[0]?.reasons).toContain('Deer Valley (16″) would score 9.5 with a DV Ikon reservation for Otakar');
    const marginal = pickTomorrow(scenario('2027-01-05 19:00', { tonight: { 'deer-valley': 1 }, bookings: [] }));
    expect(labels(marginal).some((l) => l.includes('Deer Valley'))).toBe(false);
  });

  it('pick#05: offers to cancel a held DV reservation when the pick goes elsewhere', () => {
    const bookings = [{ date: '2027-01-06', kind: 'dv-lift' as const, personId: 'o' }];
    const res = pick(scenario('2027-01-06 07:30', { o: { solitude: 6, 'deer-valley': 1 }, bookings }));
    expect(res.pick).toBe('solitude');
    expect(labels(res)).toContain('Cancel Deer Valley reservation');
    const late = pick(scenario('2027-01-06 14:00', { o: { solitude: 6, 'deer-valley': 1 }, bookings }));
    expect(labels(late)).not.toContain('Cancel Deer Valley reservation'); // past the 11:00 AM the exclusion quotes
  });

  it('pick#13, parking#01: the exclusion prints a 12 h cancel time and says sold out on sold-out dates', () => {
    const open = pick(scenario('2027-01-06 07:00', { bookings: [] })).excluded.find((x) => x.resort === 'deer-valley');
    expect(open?.reasons[0]).toMatch(/\(same-day if space; cancel by 11:00 AM\)$/);
    expect(open?.codes).toEqual(['dv-reservation']);
    const held = pick(scenario('2026-12-30 07:00', { bookings: [] })).excluded.find((x) => x.resort === 'deer-valley');
    expect(held?.reasons[0]).toContain('(sold out: cancellations only; cancel by 11:00 AM)');
    const t = pickTomorrow(scenario('2026-12-29 19:00', { tonight: { 'deer-valley': 16 }, bookings: [] }));
    expect(labels(t)).toContain('Watch Ikon for Deer Valley cancellations');
  });
});

describe('reason wording', () => {
  it("pick#06: Snowbird's figure is its 24 h total and says so", () => {
    const args = scenario('2027-01-06 07:00', { o: { snowbird: 12, alta: 12 } });
    const s = args.snap.resorts.snowbird.data?.snow;
    if (s) s.new24hIn = 14;
    expect(why(pick(args), 'snowbird')[0]).toMatch(/^14″ in 24 h \(resort report /);
  });

  it('pick#11: 24 h snow is a total, not more to come; one ski day; a threshold rounded up', () => {
    const args = scenario('2027-01-06 07:00', { o: { alta: 2 } });
    const s = args.snap.resorts.alta.data?.snow;
    if (s) s.new24hIn = 5;
    expect(why(pick(args), 'alta')[0]).toBe(`2″ overnight (resort report 6:05 AM), 5″ in 24 h`);
    expect(why(run('2027-01-31'), 'snowbird').some((x) => x.includes('~1 ski day ('))).toBe(true);
    const st = { remaining: 3, u: 0.4, threshold: 2.5098, expiringFrom: null };
    const term = { value: -2, cls: 2, kind: 'save' } as const;
    const c = { eff: 2.5, sx: 7, crewMin: false, units: 'imperial' } as const;
    expect(dayLine('snowbasin', st, term, c)).toBe('Saving Snowbasin: 2.5″ < save-threshold 2.6″ (−2)');
  });

  it("says 'last night' after the 16:00 board clear, like the hero's caption", () => {
    expect(why(pick(scenario('2027-01-05 16:30', { o: { alta: 9 } })), 'alta')[0]).toMatch(
      /^9″ last night \(resort report/,
    );
    expect(why(pick(scenario('2027-01-05 07:00', { o: { alta: 9 } })), 'alta')[0]).toMatch(/^9″ overnight \(/);
  });

  it('gates: the bus fallback names the route near the base', () => {
    const res = run('2027-01-02', { o: all(2, { brighton: 10, solitude: 10 }), bookings: [] });
    expect(why(res, 'alta')).toContain(
      'No Alta parking reservation → UTA CS2 from 6200 S Wasatch P&R, every 30 min (free with Ikon) (−1.5)',
    );
  });

  it("pick#08: tonight's forecast is stamped with the grid's update time, not last night's issue", () => {
    const args = scenario('2027-01-05 19:00', { tonight: { alta: 10 } });
    const fc = args.snap.forecast['alta:summit']?.data;
    if (fc) fc.overnight.issuedAt = isoUtc(args.nowMs - 22 * HOUR);
    const first = entry(pickTomorrow(args) as PickResult, 'alta')?.reasons[0] ?? '';
    expect(first).toContain(`NWS forecast issued ${formatClockRel(fc?.updateTime ?? '', args.nowMs)}`);
    // the NWS number the hero shows, and what it counts as (review 2026-12-08: a 3″ hero beside a Quiet tier)
    expect(first).toMatch(/^10″ tonight \(NWS forecast issued [^)]*\), counts as 8″ \(forecast ×0\.8\)$/);
    expect(first).not.toContain(formatClock(args.nowMs - 22 * HOUR));
  });
});

describe('pick#10: day-scoped inputs never carry past midnight', () => {
  it("drops yesterday's report and reads a pre-midnight grid's 'tonight' as this night", () => {
    const args = scenario('2027-01-06 00:30', { o: all(9), tonight: { snowbasin: 3 } });
    // Reports stamped before midnight whose stored reportIsToday is still true (the row refetches at :05/:10).
    for (const r of ['alta', 'snowbasin'] as const) {
      const s = args.snap.resorts[r].data?.snow;
      if (s) s.reportAt = '2027-01-05T16:00:00-07:00';
    }
    const sb = args.snap.forecast['snowbasin:summit']?.data;
    if (sb) sb.overnight.to = '2027-01-05T08:00:00-07:00';
    const res = pick(args);
    const fresh = (r: ResortId) => (entry(res, r) ?? res.excluded.find((x) => x.resort === r))?.fresh;
    expect(fresh('alta')?.source).not.toBe('report');
    expect(fresh('brighton')?.source).toBe('report'); // reportAt 06:05 today in the scenario
    expect(fresh('snowbasin')).toMatchObject({ source: 'forecast' }); // no SNOTEL for Snowbasin
    expect(fresh('snowbasin')?.overnightIn).toBeCloseTo(0.8 * 3, 6); // the pre-midnight row's tonight
  });
});
