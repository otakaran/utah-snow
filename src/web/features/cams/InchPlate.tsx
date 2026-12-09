// The overnight-inches plate drawn over a stake still (the briefing's StakeRow, each #/cams lead tile): the resort
// report, else the pick's SNOTEL or forecast input, with OVERNIGHT (LAST NIGHT after the 16:00 board clear; and that
// source) right under the number.
// Nothing when there is no number; a dry 0.0 is drawn quiet. Styles: cams/gallery.css `.cam-inches`.
import type { ResortId } from '../../../shared/types.ts';
import { fmt } from '../../../shared/units.ts';
import { units } from '../../data/settings.ts';
import { serverNow, snapshot } from '../../data/snapshot.ts';
import { isDrySnow } from '../../lib/format.ts';
import { crewPick, overnightCaption, overnightFor } from '../pick-card/index.ts';

export function InchPlate({ resort }: { resort: ResortId | null }) {
  const now = serverNow.value;
  const o = overnightFor(snapshot.value, crewPick.value, resort, now);
  const q = fmt('snow', o.inches, units.value);
  if (q.value === '—') return null;
  const cap = overnightCaption(now);
  return (
    <span class="cam-inches">
      <span class={isDrySnow(q.value) ? 'cam-inches-num num is-dry' : 'cam-inches-num num'}>
        {q.value}
        <small>{q.unit}</small>
      </span>
      <span class="cam-inches-cap">{o.note ? `${cap} · ${o.note}` : cap}</span>
    </span>
  );
}
