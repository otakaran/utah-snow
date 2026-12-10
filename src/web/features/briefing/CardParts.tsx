// ResortCard pieces (spec §8.2 `resorts`): the days-left line, the pre-season countdown and the snow numbers.
// A report from before today (rechecked against the clock, so a pre-midnight row never counts after midnight) shows
// as 'Last report …' with no overnight number; after the 16:00 board clear the caption reads LAST NIGHT.
import { RESORTS } from '../../../../config/resorts.ts';
import { oldReport } from '../../../shared/season.ts';
import { localDate } from '../../../shared/time.ts';
import type { ResortId, ResortSnapshot } from '../../../shared/types.ts';
import { fmt, type Units } from '../../../shared/units.ts';
import { clockRel, isDrySnow } from '../../lib/format.ts';
import { Countdown } from '../../ui/Countdown.tsx';
import { overnightCaption } from '../pick-card/index.ts';
import { type DaysPart, preseasonLine } from './resort-facts.ts';

/** '6 me · 4 crew min', each number first. */
export function DaysLeft({ parts }: { parts: DaysPart[] }) {
  return (
    <>
      {parts.map((x, i) => (
        <span key={x.label}>
          {i > 0 ? ' · ' : ''}
          {x.n === null ? null : <span class="num">{x.n} </span>}
          {x.label}
        </span>
      ))}
    </>
  );
}

export function PreSeason({ id, now }: { id: ResortId; now: number }) {
  const open = RESORTS[id].projectedOpen;
  const today = localDate(now);
  return (
    <div class="rc-pre">
      {open ? <Countdown today={today} to={open} word="to opening" /> : null}
      <p>{preseasonLine(id, today)}</p>
    </div>
  );
}

export function Snow({ data, units, now }: { data: Partial<ResortSnapshot> | null; units: Units; now: number }) {
  const s = data?.snow;
  const old = oldReport(s, now); // yesterday's overnight is not this morning's
  const big = fmt('snow', old ? null : s?.overnightIn, units);
  return (
    <dl class="rc-snow">
      {old ? (
        <div class="rc-old">
          <dt>Last report</dt>
          <dd>{clockRel(s?.reportAt, now)}</dd>
        </div>
      ) : null}
      <div class="rc-snow-main">
        <dt>{overnightCaption(now)}</dt>
        <dd class={`num rc-big${isDrySnow(big.value) ? ' is-dry' : big.value === '—' ? ' is-none' : ''}`}>
          {big.value}
          {big.unit ? <span class="rc-unit">{big.unit}</span> : null}
        </dd>
      </div>
      <div>
        <dt>24 h</dt>
        <dd class={isDrySnow(fmt('snow', s?.new24hIn, units).text) ? 'num is-dry' : 'num'}>
          {fmt('snow', s?.new24hIn, units).text}
        </dd>
      </div>
      <div>
        <dt>Base</dt>
        <dd class="num">{fmt('snow', s?.baseDepthIn, units).text}</dd>
      </div>
    </dl>
  );
}
