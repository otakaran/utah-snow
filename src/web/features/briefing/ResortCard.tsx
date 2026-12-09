// ResortCard (spec §8.2 `resorts`): hero still, overnight / 24 h / base, days left, drive with live delay, lifts and
// trails, summit wind, parking chip, freshness and a link to #/resort/:id. Pre-season hides the snow numbers, lifts
// and trails, and counts the days to the projected opening. The picked resort gets the "Today's pick" outline and
// flag. The hero still comes in as a slot (the cams feature). A flex column, so every card's foot lines up.
// `compact` (one-column phones): a <details> whose summary is the name row; only the pick starts open, and a closed
// card mounts no hero until it is first opened, so it requests no still.
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { RESORTS } from '../../../../config/resorts.ts';
import { ageMin, badge } from '../../../shared/freshness.ts';
import { withObs } from '../../../shared/obs-weather.ts';
import { parkingCal } from '../../../shared/parking.ts';
import { localDate } from '../../../shared/time.ts';
import type { Block, ObsNow, ResortId, ResortSnapshot } from '../../../shared/types.ts';
import type { Units } from '../../../shared/units.ts';
import { dvSoldOut } from '../../data/snapshot.ts';
import { FreshnessBadge } from '../../ui/FreshnessBadge.tsx';
import { StatusChip } from '../../ui/StatusChip.tsx';
import { isStale, resortFreshWord, resortWord } from '../../ui/status.ts';
import { liveParkingLine } from '../resort/index.ts';
import { DaysLeft, PreSeason, Snow } from './CardParts.tsx';
import { type DaysPart, liftsText, parkingTag, trailsText, windTag, windText } from './resort-facts.ts';

export interface ResortCardProps {
  id: ResortId;
  block: Block<ResortSnapshot> | undefined;
  now: number;
  units: Units;
  isPick: boolean;
  /** NWS station readings (snapshot.obs) that fill the summit wind where the resort reports none. */
  obs: Record<string, ObsNow> | null;
  /** The pick flag's words: "Today's pick", "Preview pick" (pick-card pickFlag). */
  flag: string;
  /** Local date the parking rules apply to (the pick's target date). */
  date: string;
  drive: string;
  daysLeft: DaysPart[];
  hero: ComponentChildren;
  /** One-column phones: a <details> that only the pick opens by itself. */
  compact: boolean;
}

export function ResortCard(p: ResortCardProps) {
  const def = RESORTS[p.id];
  const data: Partial<ResortSnapshot> | null = p.block?.data ?? null;
  const meta = p.block?.meta;
  const b = meta ? badge(meta, p.now) : 'red';
  const st = resortWord(p.block, p.id, p.now);
  const pre = data?.season === 'preseason';
  const park = p.date ? parkingCal(p.id, p.date, dvSoldOut.value) : null;
  const [opened, setOpened] = useState(false); // compact: opened once, so the hero stays mounted
  const today = localDate(p.now);
  const wx = withObs(p.id, data?.weather, p.obs, p.now); // gaps filled from NWS stations, tagged
  const tags = [
    parkingTag(park, today, liveParkingLine(p.id, p.block, p.now)),
    park?.liftReservation ? (park.soldOut ? 'Ikon reservations sold out' : 'Ikon lift reservation') : null,
    def.skiersOnly ? 'Skiers only' : null,
  ].filter((t) => t !== null);
  const top = (
    <>
      {p.isPick ? (
        <span class="rc-flag">
          <span aria-hidden="true">★</span> {p.flag}
        </span>
      ) : null}
      <h3 class="rc-name">{def.name}</h3>
      <StatusChip tone={st.tone} word={st.word} stale={isStale(b) && st.hedge} />
    </>
  );
  const body = (
    <div class="rc-body">
      <div class="rc-mid">
        <div class="rc-hero">{!p.compact || p.isPick || opened ? p.hero : null}</div>
        {pre ? <PreSeason id={p.id} now={p.now} /> : <Snow data={data} units={p.units} now={p.now} />}
      </div>
      <dl class="rc-facts">
        {pre ? null : (
          <>
            <div>
              <dt>Lifts</dt>
              <dd>{liftsText(data?.lifts)}</dd>
            </div>
            <div>
              <dt>Trails</dt>
              <dd>{trailsText(data?.trails)}</dd>
            </div>
          </>
        )}
        <div>
          <dt>Drive</dt>
          <dd>{p.drive}</dd>
        </div>
        <div>
          <dt>
            Summit wind
            {wx.windFrom ? <span class="rc-src">{windTag(wx)}</span> : null}
          </dt>
          <dd>{windText(wx.weather, p.units)}</dd>
        </div>
        <div class="rc-wide">
          <dt>Days left</dt>
          <dd>
            <DaysLeft parts={p.daysLeft} />
          </dd>
        </div>
      </dl>
      {tags.length > 0 ? (
        <p class="rc-tags">
          {tags.map((t) => (
            <span key={t} class="rc-tag">
              {t}
            </span>
          ))}
        </p>
      ) : null}
      <div class="rc-foot">
        {meta ? <FreshnessBadge badge={b} age={ageMin(meta, p.now)} label={resortFreshWord(b, data?.season)} /> : null}
        <a class="rc-link" href={`#/resort/${p.id}`} aria-label={`${def.name} details`}>
          Details →
        </a>
      </div>
    </div>
  );
  const root = {
    class: `rc${p.isPick ? ' is-pick' : ''}`,
    'aria-label': p.isPick ? `${def.name}, ${p.flag.toLowerCase()}` : def.name,
    'data-testid': 'resort-card',
    'data-resort': p.id,
  };
  if (!p.compact) {
    return (
      <article {...root}>
        <div class="rc-top">{top}</div>
        {body}
      </article>
    );
  }
  // `open` is written only when isPick changes, so a tap's own open/closed state survives re-renders.
  return (
    <details
      {...root}
      open={p.isPick}
      onToggle={(e) => {
        if ((e.currentTarget as HTMLDetailsElement).open) setOpened(true);
      }}
    >
      <summary class="rc-top">{top}</summary>
      {body}
    </details>
  );
}
