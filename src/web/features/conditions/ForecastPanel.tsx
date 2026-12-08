// ForecastPanel (spec §8.2 `forecast`, the briefing teaser; #/weather has the rest): per resort, NWS snow for today
// (08-16), tonight (16-08) and tomorrow (08-16) as base–summit ranges and the Open-Meteo model spread for today +
// tomorrow, then the week's leader line and a "Full weather →" link. From 16:00 the past "Today" column drops, so
// the table leads with Tonight. Units follow the toggle. From 900 px the notes sit beside the table (conditions.css).
import { useEffect } from 'preact/hooks';
import { RESORT_IDS } from '../../../../config/resorts.ts';
import { addDays, formatLocalDate, localDate } from '../../../shared/time.ts';
import { type Units, unitOf } from '../../../shared/units.ts';
import { omFor, openMeteo, openMeteoRetryAt, openMeteoStatus, startOpenMeteo } from '../../data/open-meteo.ts';
import { serverNow, snapshot } from '../../data/snapshot.ts';
import { ageText, clock, isDrySnow } from '../../lib/format.ts';
import { weatherHref } from '../../router.ts';
import { Section } from '../../ui/Section.tsx';
import { forecastRow, SLOTS, type Slot, slotsNow, todayPast } from './forecast-rows.ts';
import { MODEL_RATIOS } from './model-rows.ts';
import { worstMeta } from './panel-meta.ts';
import { SourceLine } from './SourceLine.tsx';
import { leaderText, weekDates, weekLeader, weekRows } from './week-rows.ts';

export interface ForecastPanelProps {
  /** Display units (settings); stored values are imperial. Default 'imperial'. */
  units?: Units;
  /** Channel number in the heading ('06' on the briefing). */
  no?: string;
}

const WINDOW: Record<Slot, (wd: string) => string> = {
  today: () => 'today 8 AM–4 PM',
  tonight: () => 'tonight 4 PM–8 AM',
  tomorrow: (wd) => `${wd} 8 AM–4 PM`,
};
const rangesNote = (units: Units, slots: readonly Slot[], wd: string): string =>
  `Snow in ${units === 'metric' ? 'cm' : 'inches'}, base to summit: ${slots.map((s) => WINDOW[s](wd)).join(', ')}.`;
const BLANK_NOTE = '— = NWS grid not reported.';

function ModelsNote({ now, days }: { now: number; days: string }) {
  const om = openMeteo.value;
  const status = openMeteoStatus.value;
  const retry = openMeteoRetryAt.value;
  if (!om) return status === 'loading' ? <p class="cond-note">Models: loading Open-Meteo…</p> : null;
  const age = ageText((now - om.at) / 60_000);
  const held = retry > now ? `; Open-Meteo is rate-limited, next try ${clock(retry)}` : '';
  return (
    <p class="cond-note">
      Models: range of 4 Open-Meteo models (HRRR, NBM, ECMWF, GFS) for {days} ({MODEL_RATIOS}), updated {age}
      {held}.
    </p>
  );
}

const HEAD: Record<Slot, (wd: string) => string> = {
  today: () => 'Today',
  tonight: () => 'Tonight',
  tomorrow: (wd) => wd,
};

export function ForecastPanel({ units = 'imperial', no }: ForecastPanelProps) {
  useEffect(() => startOpenMeteo(), []);
  const snap = snapshot.value;
  const now = serverNow.value;
  const today = localDate(now);
  const tomorrow = today ? addDays(today, 1) : '';
  const evening = todayPast(now); // the table leads with Tonight; the models sum tomorrow only
  const dates = { today, tomorrow, models: evening ? [tomorrow] : [today, tomorrow] };
  const om = openMeteo.value;
  const rows = RESORT_IDS.map((id) =>
    forecastRow(
      id,
      snap?.forecast[`${id}:base`]?.data,
      snap?.forecast[`${id}:summit`]?.data,
      dates,
      units,
      omFor(om?.data, id)?.daily,
    ),
  );
  const fresh = worstMeta(
    RESORT_IDS.flatMap((id) => [snap?.forecast[`${id}:base`]?.meta, snap?.forecast[`${id}:summit`]?.meta]),
    now,
  );
  const wd = tomorrow ? formatLocalDate(tomorrow, 'weekday') : 'tomorrow';
  const slots = slotsNow(now);
  const blank = rows.some((r) => SLOTS.every((s) => r[s] === '—'));
  const notes = [rangesNote(units, slots, wd), blank ? BLANK_NOTE : ''].filter(Boolean);
  const lead = leaderText(weekLeader(weekRows(snap?.forecast, weekDates(today), units, om?.data)), today);
  const snowUnit = unitOf('snow', units);
  return (
    <Section
      testid="forecast"
      title="Forecast"
      index={no}
      class="cond-fc"
      sub={<SourceLine source="NWS" fresh={fresh} />}
    >
      {snap ? (
        <div class="cond-card cond-fc-card">
          <table class="cond-fc-table" aria-label={`Snow forecast per resort, base to summit, in ${snowUnit}`}>
            <thead>
              <tr>
                <th scope="col">Resort</th>
                {slots.map((s) => (
                  <th key={s} scope="col">
                    {HEAD[s](wd)}
                  </th>
                ))}
                <th scope="col">Models</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} data-testid="forecast-row" data-resort={r.id}>
                  <th scope="row">{r.name}</th>
                  {slots.map((s) => (
                    <td key={s} class={isDrySnow(r[s]) ? 'cond-fc-snow is-dry' : 'cond-fc-snow'}>
                      {r[s]}
                    </td>
                  ))}
                  <td>{r.models}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div class="cond-fc-notes">
            {lead ? (
              <p class="cond-fc-lead">
                <span class="cond-dim">This week · </span>
                {lead}
              </p>
            ) : null}
            {notes.map((n) => (
              <p key={n} class="cond-note">
                {n}
              </p>
            ))}
            <ModelsNote now={now} days={evening ? wd : `today + ${wd}`} />
            <a class="cond-link" href={weatherHref()}>
              Full weather →
            </a>
          </div>
        </div>
      ) : (
        <p class="cond-empty">Loading forecast…</p>
      )}
    </Section>
  );
}
