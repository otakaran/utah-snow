import { describe, expect, it } from 'vitest';
import { compass, withObs } from './obs-weather.ts';
import { HOUR, isoUtc, MIN } from './time.ts';
import type { ObsNow, WeatherNow } from './types.ts';

const NOW = Date.parse('2026-12-07T07:10:00Z');
const NONE: WeatherNow = {
  ...{ baseTempF: null, midTempF: null, summitTempF: null, summitWindMph: null, summitGustMph: null },
  ...{ windDir: null, sky: null, obsAt: null, src: 'none' },
};
const obs = (station: string, r: Partial<ObsNow>, ageMin: number): ObsNow => ({
  ...{ station, tempF: null, windMph: null, gustMph: null, dirDeg: null },
  ...r,
  at: isoUtc(NOW - ageMin * MIN),
});

describe('withObs (review weather#02)', () => {
  it("fills Brighton's empty row from BRW, tagged with the station", () => {
    const brw = obs('BRW', { tempF: 11.1, windMph: 3.4, dirDeg: 214.6 }, 71);
    const f = withObs('brighton', NONE, { BRW: brw }, NOW);
    expect(f.weather).toMatchObject({ summitWindMph: 3.4, windDir: 'SW', summitTempF: 11.1, summitGustMph: null });
    expect(f.station).toBe('BRW');
    expect(f.at).toBe(brw.at);
  });

  it('leaves the gaps for a reading over 3 h old', () => {
    const f = withObs('brighton', NONE, { BRW: obs('BRW', { tempF: 11, windMph: 3 }, 4 * 60) }, NOW);
    expect(f.weather.summitWindMph).toBeNull();
    expect(f.station).toBeNull();
  });

  it("takes Snowbasin's gust-only OGP reading without inventing a speed or direction", () => {
    const own = { ...NONE, src: 'snowbasin', summitTempF: 14 };
    const f = withObs('snowbasin', own, { OGP: obs('OGP', { gustMph: 4, dirDeg: 187 }, 55) }, NOW);
    expect(f.weather).toMatchObject({ summitGustMph: 4, summitWindMph: null, windDir: null, summitTempF: 14 });
    expect(f.station).toBe('OGP');
  });

  it("keeps the resort's own values and fills only the missing gust (Alta from Hidden Peak)", () => {
    const alta = { ...NONE, src: 'alta', summitWindMph: 11, windDir: 'SE', summitTempF: 9 };
    const hdp = obs('HDP', { tempF: 5, windMph: 20, gustMph: 31, dirDeg: 300 }, 30);
    const f = withObs('alta', alta, { HDP: hdp, AGD: obs('AGD', { tempF: 18 }, 30) }, NOW);
    expect(f.weather).toMatchObject({ summitWindMph: 11, windDir: 'SE', summitTempF: 9, summitGustMph: 31 });
    expect(f.weather.baseTempF).toBe(18);
    expect(f.station).toBe('HDP · AGD');
    expect(f).toMatchObject({ windFrom: 'HDP', gustOnly: true }); // the card tags the gust with its station
    const calm = withObs('alta', alta, { HDP: { ...hdp, gustMph: 8 } }, NOW);
    expect(calm.weather.summitGustMph).toBeNull(); // a borrowed gust below Alta's own 11 mph is left out
    expect(withObs('alta', alta, null, NOW + HOUR).station).toBeNull();
  });

  it('maps degrees to the 16-point compass', () => {
    expect([compass(0), compass(214.6), compass(350), compass(-10)]).toEqual(['N', 'SW', 'N', 'N']);
  });
});
