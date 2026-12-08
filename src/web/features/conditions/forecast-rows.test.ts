import { describe, expect, it } from 'vitest';
import { zonedToUtc } from '../../../shared/time.ts';
import type { NwsDay, PointForecast } from '../../../shared/types.ts';
import type { OmSeries } from '../../data/open-meteo.ts';
import {
  afdBullets,
  forecastRow,
  levelStatus,
  modelSpread,
  range,
  slotsNow,
  todayPast,
  windText,
} from './forecast-rows.ts';

const DATES = { today: '2026-12-28', tomorrow: '2026-12-29' };

function day(over: Partial<NwsDay>): NwsDay {
  return {
    date: DATES.today,
    snowIn: 0,
    snowDayIn: 0,
    snowNightIn: 0,
    qpfIn: 0,
    snowLevelMinFt: null,
    snowLevelMaxFt: null,
    gustMaxMph: null,
    windMaxMph: null,
    tMinF: null,
    tMaxF: null,
    popMax: null,
    ...over,
  };
}

function point(today: number, tonight: number, tomorrow: number, d: Partial<NwsDay>): PointForecast {
  return {
    days: [day(d)],
    todayDaytimeSnowIn: today,
    tonightSnowIn: tonight,
    tomorrowDaytimeSnowIn: tomorrow,
  } as unknown as PointForecast;
}

describe('range', () => {
  it('formats min–max in the chosen units and collapses equal ends', () => {
    expect(range('snow', [2.9, 1.1], 'imperial')).toBe('1.1–2.9″');
    expect(range('snow', [1.1, 2.9], 'metric')).toBe('3–7 cm');
    expect(range('snow', [2, 2.04], 'imperial')).toBe('2″');
    expect(range('snow', [0, 10.4], 'imperial')).toBe('0–10″');
    expect(range('snow', [null, undefined], 'imperial')).toBe('—');
    expect(range('snow', [0.4, 1.6], 'metric', true)).toBe('1–4');
  });

  it('joins a range below zero with a true minus and "to" (weather#06)', () => {
    expect(range('temp', [-6, -1], 'imperial')).toBe('\u22126 to \u22121°F');
    expect(range('temp', [-6, 5], 'imperial')).toBe('\u22126 to 5°F');
    expect(range('temp', [3, 17], 'imperial')).toBe('3–17°F');
  });
});

describe('windText', () => {
  it('prints sustained wind and gust', () => {
    expect(windText(day({ windMaxMph: 13, gustMaxMph: 25 }), 'imperial')).toBe('13 g25');
    expect(windText(day({ windMaxMph: 10, gustMaxMph: null }), 'metric')).toBe('16');
    expect(windText(undefined, 'imperial')).toBe('—');
  });
});

describe('modelSpread', () => {
  const daily = {
    time: ['2026-12-28', '2026-12-29', '2026-12-30'],
    snowfall_sum_ncep_hrrr_conus: [4, 3, null],
    snowfall_sum_ecmwf_ifs: [1, 1.5, 0],
    snowfall_sum_ncep_gfs_global: [null, 2, 0],
  } as OmSeries;

  it('sums each model over the dates and drops models missing a day', () => {
    expect(modelSpread(daily, ['2026-12-28', '2026-12-29'])).toEqual({ min: 2.5, max: 7, n: 2 });
    expect(modelSpread(daily, ['2026-12-31'])).toBeNull();
    expect(modelSpread(null, ['2026-12-28'])).toBeNull();
  });
});

describe('forecastRow', () => {
  const alta = forecastRow('alta', point(1, 2, 0, {}), point(3, 5, 1, {}), DATES, 'imperial');

  it('builds base–summit ranges', () => {
    expect([alta.today, alta.tonight, alta.tomorrow, alta.models]).toEqual(['1–3', '2–5', '0–1', '—']);
  });

  it('shows dashes for placeholder rows (the e2e seed stores {})', () => {
    const empty = {} as PointForecast;
    expect(forecastRow('brighton', empty, empty, DATES, 'imperial').today).toBe('—');
  });

  it("shifts a row parsed yesterday: its 'tomorrow' is today, the rest drops (pick#10, review 2026-12-08)", () => {
    const old = { ...point(1, 2, 4, {}), overnight: { to: '2026-12-27T08:00:00-07:00' } } as PointForecast;
    const row = forecastRow('alta', old, old, DATES, 'imperial');
    expect([row.today, row.tonight, row.tomorrow]).toEqual(['4', '—', '—']);
    const older = { ...old, overnight: { to: '2026-12-26T08:00:00-07:00' } } as PointForecast;
    expect(forecastRow('alta', older, older, DATES, 'imperial').today).toBe('—');
    const now = { ...old, overnight: { to: '2026-12-28T08:00:00-07:00' } } as PointForecast;
    expect(forecastRow('alta', now, now, DATES, 'imperial').tonight).toBe('2');
  });

  it("leads with Tonight once today's window has passed (weather#09)", () => {
    const at = (hm: string) => zonedToUtc(`2026-12-28 ${hm}`) ?? 0;
    expect(todayPast(at('23:00'))).toBe(true);
    expect(todayPast(at('09:00'))).toBe(false);
    expect(slotsNow(at('16:00'))).toEqual(['tonight', 'tomorrow']);
    expect(slotsNow(at('15:59'))).toEqual(['today', 'tonight', 'tomorrow']);
  });
});

describe('levelStatus', () => {
  it('judges the snow level against the true elevation on a day with precipitation', () => {
    const wet = (o: Partial<NwsDay>) => day({ qpfIn: 0.3, ...o });
    expect(levelStatus(wet({ snowLevelMinFt: 5000, snowLevelMaxFt: 6000 }), 8530)?.word).toBe('Snow');
    expect(levelStatus(wet({ snowLevelMinFt: 8000, snowLevelMaxFt: 9000 }), 8530)?.word).toBe('Mix');
    expect(levelStatus(wet({ snowLevelMinFt: 9000, snowLevelMaxFt: 9500 }), 8530)?.word).toBe('Rain');
    expect(levelStatus(day({ qpfIn: 0, snowLevelMaxFt: 9500 }), 8530)).toBeNull();
  });
});

describe('afdBullets', () => {
  it('splits KEY MESSAGES on leading dashes and joins wrapped lines', () => {
    expect(afdBullets('- One low.\n- Two\n  continues.\n')).toEqual(['One low.', 'Two continues.']);
    expect(afdBullets(null)).toEqual([]);
  });
});
