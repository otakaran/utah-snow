import { describe, expect, it } from 'vitest';
import type { OmLocation } from '../open-meteo.ts';
import raw from './fixtures/20261207-nbm.json?raw';
import { MODEL_RATIO_NOTE, normalizeOm, scaleModelSnow } from './normalize.ts';

const alta = (JSON.parse(raw) as { alta: OmLocation }).alta;
const FETCHED = Date.parse('2026-12-07T07:00:00Z');
const at = (loc: OmLocation, block: 'hourly' | 'daily', key: string, i: number): unknown => loc[block][key]?.[i];

describe('model snow at 12:1 (review weather#03)', () => {
  it('rescales ECMWF and GFS snowfall from 7:1 to 12:1, hourly and daily', () => {
    const i = alta.hourly.time.indexOf('2026-12-11T12:00');
    expect(at(alta, 'hourly', 'snowfall_ecmwf_ifs', i)).toBe(0.083);
    expect(at(alta, 'hourly', 'precipitation_ecmwf_ifs', i)).toBe(0.012);
    const scaled = scaleModelSnow(alta);
    expect(at(scaled, 'hourly', 'snowfall_ecmwf_ifs', i)).toBeCloseTo(0.142, 3);
    expect(at(scaled, 'daily', 'snowfall_sum_ncep_gfs_global', 4)).toBeCloseTo(
      ((at(alta, 'daily', 'snowfall_sum_ncep_gfs_global', 4) as number) * 12) / 7,
      3,
    );
    expect(scaled.hourly.precipitation_ecmwf_ifs).toBe(alta.hourly.precipitation_ecmwf_ifs);
  });

  it('leaves NBM to its own block fix and HRRR at 7:1 until a storm confirms it', () => {
    const scaled = scaleModelSnow(alta);
    expect(scaled.hourly.snowfall_ncep_nbm_conus).toBe(alta.hourly.snowfall_ncep_nbm_conus);
    expect(scaled.daily.snowfall_sum_ncep_hrrr_conus).toBe(alta.daily.snowfall_sum_ncep_hrrr_conus);
    expect(MODEL_RATIO_NOTE).toBe('ECMWF/GFS at 12:1');
  });

  it('never touches a repeat-looking block that starts within a day of a mid-day fetch', () => {
    const time = ['2026-12-11', '2026-12-12'].flatMap((d) =>
      Array.from({ length: 24 }, (_, h) => `${d}T${String(h).padStart(2, '0')}:00`),
    );
    const snow = [...Array(30).fill(0), ...Array(6).fill(0.06), ...Array(6).fill(0.3), ...Array(6).fill(0.12)];
    const precip = [...Array(30).fill(0), ...Array(6).fill(0.005), ...Array(6).fill(0.02), ...Array(6).fill(0.01)];
    const loc = {
      latitude: 0,
      longitude: 0,
      elevation: 0,
      utc_offset_seconds: -25200,
      hourly: { time, snowfall_ncep_nbm_conus: snow, precipitation_ncep_nbm_conus: precip },
      daily: { time: ['2026-12-11', '2026-12-12'] },
    };
    // Fetched Fri Dec 11 12:00 MST: Dec 12 06-11 (before 12:00, fetch + 24 h) keeps its values; 12-17 and 18-23 divide.
    const [n] = normalizeOm([loc], Date.parse('2026-12-11T19:00:00Z'));
    const out = n?.hourly.snowfall_ncep_nbm_conus as number[];
    expect(out.slice(30, 36)).toEqual(Array(6).fill(0.06));
    expect(out.slice(36, 48)).toEqual([...Array(6).fill(0.05), ...Array(6).fill(0.02)]);
  });

  it('normalizes a fresh payload once: NBM Fri Dec 11 falls to about 0.48″, ECMWF rises by 12/7', () => {
    const [n] = normalizeOm([alta], FETCHED);
    expect(at(n as OmLocation, 'daily', 'snowfall_sum_ncep_nbm_conus', 4)).toBeCloseTo(0.476, 2);
    expect(at(n as OmLocation, 'daily', 'snowfall_sum_ecmwf_ifs', 4)).toBeCloseTo(
      ((at(alta, 'daily', 'snowfall_sum_ecmwf_ifs', 4) as number) * 12) / 7,
      3,
    );
  });
});
