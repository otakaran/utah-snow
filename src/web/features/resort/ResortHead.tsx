// Resort page `head` (spec §8.7.1): name (outranks the number), season status, the big overnight number with the
// OVERNIGHT caption right under it, the resort's staff banners this morning, 24 h / base / lifts / trails, days left,
// drive, today's parking (HeadLines.tsx), then the source links with their freshness. Pre-season hides the (empty) snow numbers; a missing value is a dim dash, never glowing.
import { RESORTS } from '../../../../config/resorts.ts';
import { CORRIDORS } from '../../../../config/roads.ts';
import { ageMin, badge } from '../../../shared/freshness.ts';
import { oldReport, openingText } from '../../../shared/season.ts';
import type { Block, ResortId, ResortSnapshot } from '../../../shared/types.ts';
import type { Units } from '../../../shared/units.ts';
import { clockRel, qty } from '../../lib/format.ts';
import { FreshnessBadge } from '../../ui/FreshnessBadge.tsx';
import { StatusChip } from '../../ui/StatusChip.tsx';
import { isStale, resortFreshWord, resortWord } from '../../ui/status.ts';
import { overnightCaption } from '../pick-card/index.ts';
import { Amount, Count, Tile } from './Amount.tsx';
import { DaysLine, DriveLine, ParkingLine } from './HeadLines.tsx';
import { alertsLine, type DaysLeft, type DriveInfo, liveParkingLine, ofTotal, resortData } from './resort-model.ts';

interface Props {
  id: ResortId;
  block: Block<ResortSnapshot> | undefined;
  drive: DriveInfo;
  today: string; // Denver date
  now: number;
  units: Units;
  days: DaysLeft;
}

const external = { target: '_blank', rel: 'noreferrer' } as const;

export function ResortHead({ id, block, drive, today, now, units, days }: Props) {
  const def = RESORTS[id];
  const r = resortData(block?.data);
  const fresh = block ? badge(block.meta, now) : null;
  const season = resortWord(block, id, now);
  const pre = r?.season === 'preseason'; // every snow field is null until the first report (spec §5.5)
  const links: { conditions: string; lifts?: string } = def.links;
  const alerts = alertsLine(block, now);
  return (
    <section data-testid="head" class="rs-head" aria-labelledby="rs-name">
      <p class="rs-label rs-dim">
        {CORRIDORS[def.corridor].label} · base {qty('elevation', def.base.ft, units)}
      </p>
      <h1 id="rs-name" class="rs-name">
        {def.name}
      </h1>
      <div class="rs-flex">
        <StatusChip tone={season.tone} word={season.word} stale={isStale(fresh) && season.hedge} size="lg" />
        {pre ? <span class="rs-dim">{openingText(def.projectedOpen, today)}</span> : null}
      </div>
      {alerts ? (
        <p class="rs-warn" data-testid="resort-alerts">
          {alerts}
        </p>
      ) : null}
      <div class="rs-flex rs-hero">
        {pre ? null : (
          <p class="rs-big">
            <Amount
              kind="snow"
              value={oldReport(r?.snow, now) ? null : r?.snow.overnightIn}
              units={units}
              class="rs-snow"
            />
            <span class="rs-label">{overnightCaption(now)}</span>
            {r?.snow.reportAt ? <span class="rs-dim rs-small">report {clockRel(r.snow.reportAt, now)}</span> : null}
          </p>
        )}
        <dl class="rs-tiles rs-cols-4">
          {pre ? null : (
            <>
              <Tile label="24 h">
                <Amount kind="snow" value={r?.snow.new24hIn} units={units} class="rs-snow" />
              </Tile>
              <Tile label="Base">
                <Amount kind="snow" value={r?.snow.baseDepthIn} units={units} />
              </Tile>
            </>
          )}
          <Tile label="Lifts open">
            <Count text={ofTotal(r?.lifts.open, r?.lifts.total)} />
          </Tile>
          <Tile label="Trails open">
            <Count text={ofTotal(r?.trails.open, r?.trails.total)} />
          </Tile>
        </dl>
      </div>
      <ul class="rs-facts">
        <li>
          <b class="rs-label rs-dim">Days left</b>
          <DaysLine d={days} />
        </li>
        <li>
          <b class="rs-label rs-dim">Drive</b>
          <DriveLine d={drive} units={units} />
        </li>
        <li>
          <b class="rs-label rs-dim">Parking today</b>
          <ParkingLine id={id} today={today} live={liveParkingLine(id, block, now)} />
        </li>
      </ul>
      <p class="rs-flex">
        <a class="rs-tap rs-btn rs-label" href={links.conditions} {...external}>
          {def.name} report ↗
        </a>
        {links.lifts ? (
          <a class="rs-tap rs-btn rs-label" href={links.lifts} {...external}>
            Lifts &amp; trails ↗
          </a>
        ) : null}
        {block ? (
          <FreshnessBadge
            badge={fresh ?? 'grey'}
            age={ageMin(block.meta, now)}
            label={resortFreshWord(fresh, r?.season)}
          />
        ) : null}
      </p>
    </section>
  );
}
