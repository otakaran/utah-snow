// The resort head's fact lines (spec §8.7.1): days left, the drive (distance in the chosen units) and today's parking
// with the live lot state this morning (Alta, Brighton) after the calendar summary.
import { parkingCal } from '../../../shared/parking.ts';
import { hm12 } from '../../../shared/time.ts';
import type { ResortId } from '../../../shared/types.ts';
import type { Units } from '../../../shared/units.ts';
import { dvSoldOut } from '../../data/snapshot.ts';
import { bookLabel, type DaysLeft, type DriveInfo, driveFrom } from './resort-model.ts';

const external = { target: '_blank', rel: 'noreferrer' } as const;

export function DaysLine({ d }: { d: DaysLeft }) {
  if (d.cap === null) return <span>{d.group}: unlimited</span>;
  const parts = [d.me === null ? '' : `me ${d.me}`, d.crew === null ? '' : `crew min ${d.crew}`].filter(Boolean);
  return (
    <span>
      <span class="rs-strong">{parts.length > 0 ? parts.join(' · ') : '—'}</span> of {d.cap} ({d.group})
      {parts.length === 0 ? (
        <>
          {' · '}
          <a class="rs-tap" href="#/tracker">
            set up the crew
          </a>
        </>
      ) : null}
    </span>
  );
}

export function DriveLine({ d, units }: { d: DriveInfo; units: Units }) {
  return (
    <span>
      <span class="rs-strong">
        {d.approx ? '≈ ' : ''}
        {d.min} min
      </span>{' '}
      {driveFrom(d, units)}
      {d.warning ? <span class="rs-warn"> · {d.warning}</span> : null}
      {d.delayMin !== null && d.delayMin > 0 ? <span class="rs-warn"> +{d.delayMin} min live</span> : null}
      {d.delayMin === 0 ? <span class="rs-dim"> · no live delay</span> : null}
    </span>
  );
}

export function ParkingLine({ id, today, live }: { id: ResortId; today: string; live: string | null }) {
  const p = parkingCal(id, today, dvSoldOut.value);
  const need = p.required || p.liftReservation;
  return (
    <span>
      <span class={need ? 'rs-strong' : undefined}>{p.summary}</span>
      {live ? (
        <span class="rs-warn" data-testid="live-lot">
          {' · '}
          {live}
        </span>
      ) : null}
      {p.book ? (
        <>
          {' · '}
          <a class="rs-tap" href={p.book} {...external}>
            {bookLabel(p)} ↗
          </a>
        </>
      ) : null}
      {p.cancelBy && need ? <span class="rs-dim"> · cancel by {hm12(p.cancelBy)}</span> : null}
    </span>
  );
}
