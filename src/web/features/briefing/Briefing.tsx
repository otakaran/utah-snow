// Morning briefing (spec §8.2; "Evening briefing" from today's last chair to midnight). Fixed order inside <main>, each section root carrying its data-testid: header, pick,
// stakes, resorts, roads, avalanche, forecast (the compact teaser; #/weather has the rest), then the system-status
// line; `footer` is app.tsx's <footer> right after <main>. Nothing autoplays here. Phones get a jump bar once the
// pick card has scrolled away (BriefJump). A stormy week adds one line under the date that opens #/weather (storm-line.ts).
import { HEROES } from '../../../../config/cams/index.ts';
import { CORRIDORS } from '../../../../config/roads.ts';
import { afterLastChair } from '../../../shared/lifts.ts';
import { localDate } from '../../../shared/time.ts';
import type { CamDef, Corridor } from '../../../shared/types.ts';
import { units } from '../../data/settings.ts';
import { serverNow, snapshot } from '../../data/snapshot.ts';
import { longDate, tripLine } from '../../lib/format.ts';
import { weatherHref } from '../../router.ts';
import { Countdown } from '../../ui/Countdown.tsx';
import { CAM_BY_ID, CamGallery, CamTile, InchPlate, StakeRow } from '../cams/index.ts';
import { AvalanchePanel, ForecastPanel, RoadsPanel, weekDates, weekRows } from '../conditions/index.ts';
import { flagPick, PickCard } from '../pick-card/index.ts';
import { BriefJump } from './BriefJump.tsx';
import { ResortCards } from './ResortCards.tsx';
import { SystemStatus } from './SystemStatus.tsx';
import { stormLine } from './storm-line.ts';
import './briefing.css';

/** A corridor's ★ briefing cams (A.7), plus the VMS sign GIFs for LCC. */
function roadCams(c: Corridor): CamDef[] {
  const def = CORRIDORS[c];
  const ids: readonly string[] = [...def.briefingCams, ...('vmsCams' in def ? def.vmsCams : [])];
  return ids.flatMap((id) => CAM_BY_ID.get(id) ?? []);
}

function BriefingHeader({ now }: { now: number }) {
  const trip = tripLine(now);
  const evening = afterLastChair(snapshot.value?.resorts, now); // from the last chair (the Jan 31 evening too)
  const today = localDate(now);
  const storm = stormLine(weekRows(snapshot.value?.forecast, weekDates(today), units.value), today, units.value);
  return (
    <section data-testid="header" class="brief-head" aria-labelledby="briefing-title">
      <h1 id="briefing-title">{evening ? 'Evening briefing' : 'Morning briefing'}</h1>
      <Countdown today={today} />
      <p>
        {longDate(now)}
        {trip ? ` · ${trip}` : null}
      </p>
      {/* the line's slot is kept on a dry or unknown week, so the pick card never drops when the snapshot lands */}
      <p class="brief-storm" aria-hidden={storm ? undefined : 'true'}>
        {storm ? (
          <a href={weatherHref(null)} data-testid="brief-storm">
            {storm} <span aria-hidden="true">→</span>
          </a>
        ) : null}
      </p>
    </section>
  );
}

export function Briefing() {
  const u = units.value;
  const pick = flagPick.value?.pick ?? null;
  return (
    <>
      <BriefingHeader now={serverNow.value} />
      <PickCard />
      <BriefJump />
      <StakeRow pick={pick} no="02" overlay={(cam) => <InchPlate resort={cam.resort ?? null} />} />
      <ResortCards hero={(id, isPick) => <CamTile id={HEROES[id]} variant="card" star={isPick} />} />
      <RoadsPanel units={u} no="04" cams={(c) => <CamGallery cams={roadCams(c)} variant="card" pick={pick} />} />
      <AvalanchePanel no="05" />
      <ForecastPanel units={u} no="06" />
      <SystemStatus />
    </>
  );
}
