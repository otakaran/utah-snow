// Resort page `weather` section (spec §8.7.5): now (ResortSnapshot.weather), the NWS 3-day forecast for base and
// summit, the NWS text forecast for the summit grid, then the Open-Meteo ModelTable (HRRR/NBM/ECMWF/GFS). The sub
// links to the resort's #/weather page (week lanes, day columns, 48-hour lanes).
import { type FilledWeather, withObs } from '../../../shared/obs-weather.ts';
import type { ObsNow, ResortId, ResortSnapshot, Snapshot } from '../../../shared/types.ts';
import type { Units } from '../../../shared/units.ts';
import { clockRel, qty } from '../../lib/format.ts';
import { weatherSrcLabel } from '../../lib/source-label.ts';
import { weatherHref } from '../../router.ts';
import { Section } from '../../ui/Section.tsx';
import { ModelTable } from '../conditions/index.ts';
import { Amount, Tile } from './Amount.tsx';
import { NwsDays } from './NwsDays.tsx';
import { NwsText } from './NwsText.tsx';

interface Props {
  id: ResortId;
  r: ResortSnapshot | null;
  forecast: Snapshot['forecast'] | undefined;
  /** NWS station readings (snapshot.obs): they fill the summit and base fields the resort does not report. */
  obs: Record<string, ObsNow> | null;
  today: string;
  now: number;
  units: Units;
}

function Now({ f, src, now, units }: { f: FilledWeather; src: string | undefined; now: number; units: Units }) {
  const w = f.weather;
  const temps = [
    { label: 'Base', v: w.baseTempF ?? null },
    { label: 'Mid', v: w.midTempF ?? null },
    { label: 'Summit', v: w.summitTempF ?? null },
  ].filter((t) => t.v !== null); // a missing reading drops its tile (Snowbird's base and mid come and go)
  return (
    <div class="rs-card">
      <h3 class="rs-h3">
        Now <span class="rs-dim">· observed {clockRel(w.obsAt ?? f.at, now)}</span>
      </h3>
      <dl class="rs-tiles rs-cols-4">
        {temps.map((t) => (
          <Tile key={t.label} label={t.label}>
            <Amount kind="temp" value={t.v} units={units} />
          </Tile>
        ))}
        <Tile label={`Summit wind${w.windDir ? ` ${w.windDir}` : ''}`}>
          <Amount kind="wind" value={w.summitWindMph} units={units} />
          {typeof w.summitGustMph === 'number' ? (
            <span class="rs-dim rs-small"> gust {qty('wind', w.summitGustMph, units)}</span>
          ) : null}
        </Tile>
      </dl>
      {w.sky ? <p>{w.sky}</p> : null}
      <p class="rs-dim rs-small">
        Source: {weatherSrcLabel(src)}
        {f.station ? ` · NWS ${f.station}` : ''}
      </p>
    </div>
  );
}

export function WeatherPanel({ id, r, obs, forecast, today, now, units }: Props) {
  const base = forecast?.[`${id}:base`];
  const summit = forecast?.[`${id}:summit`];
  return (
    <Section
      testid="weather"
      title="Weather"
      index="05"
      sub={
        <>
          NWS Salt Lake City ·{' '}
          <a class="rs-tap" href={weatherHref(id)}>
            Full weather →
          </a>
        </>
      }
    >
      {r ? (
        <Now f={withObs(id, r.weather, obs, now)} src={r.weather.src} now={now} units={units} />
      ) : (
        <p class="rs-dim">No observations yet.</p>
      )}
      <NwsDays label="summit" block={summit} today={today} now={now} units={units} />
      <NwsDays label="base" block={base} today={today} now={now} units={units} />
      <NwsText id={id} now={now} />
      <ModelTable id={id} today={today} now={now} units={units} />
    </Section>
  );
}
