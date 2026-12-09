// Pick card pieces below the hero (spec §8.2): reasons (the crew day-cost line expands per member), divergences,
// the top-3 alternatives with one reason each, and booking action links.
import { RESORTS } from '../../../../config/resorts.ts';
import type { PickResult, ResortId } from '../../../shared/types.ts';
import type { Units } from '../../../shared/units.ts';
import { serverNow, snapshot } from '../../data/snapshot.ts';
import { skiDays } from '../../data/tracker.ts';
import { isDrySnow } from '../../lib/format.ts';
import { altReason, isDayCost, memberCosts, scoreText, snowQty } from './labels.ts';
import { overnightFor } from './snow-values.ts';

const MINUS = /\([−-]\d/;

function DayCostReason({ r, text }: { r: PickResult; text: string }) {
  const cost = r.ranked.find((x) => x.resort === r.pick)?.dayCost;
  const rows =
    cost && r.members.length > 1 ? memberCosts(r.members, skiDays.value, cost.group, r.date, cost.spends) : [];
  if (rows.length === 0) return <>{text}</>;
  return (
    <details class="pick-cost">
      <summary>{text}</summary>
      <ul>
        {rows.map((m) => (
          <li key={m.id}>
            {m.name} <span class="num">{m.before}</span> → <span class="num">{m.after}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export function Reasons({ r }: { r: PickResult }) {
  const top = r.ranked.find((x) => x.resort === r.pick);
  // Divergences arrive as reasons too ('Eva would pick Alta (+4.4)'); the card shows them on their own line.
  const diverge = r.divergences.map((d) => `${d.name} would pick `);
  const shown = top?.reasons.filter((t) => !diverge.some((p) => t.startsWith(p))) ?? [];
  if (shown.length === 0) return null;
  return (
    <ul class="pick-reasons" data-testid="pick-reasons">
      {shown.map((text) => (
        <li key={text} class={MINUS.test(text) ? 'is-minus' : undefined}>
          <span class="pick-bullet" aria-hidden="true">
            {MINUS.test(text) ? '▲' : '◆'}
          </span>
          <span>{r.scope === 'crew' && isDayCost(text) ? <DayCostReason r={r} text={text} /> : text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Divergences({ r }: { r: PickResult }) {
  if (r.divergences.length === 0) return null;
  return (
    <p class="pick-diverge">
      {r.divergences.map((d, i) => (
        <span key={d.personId}>
          {i > 0 ? ' · ' : ''}
          <b>{d.name}</b> would rather ski {RESORTS[d.resort].name} (+{scoreText(d.gain)})
        </span>
      ))}
    </p>
  );
}

export function Alternatives({ r, units }: { r: PickResult; units: Units }) {
  const alts = r.ranked.filter((x) => x.resort !== r.pick).slice(0, 3);
  if (alts.length === 0) return null;
  const alt = (id: ResortId) => {
    const inches = overnightFor(snapshot.value, r, id, serverNow.value).inches;
    return inches === null ? null : (
      <span class={isDrySnow(snowQty(inches, units).text) ? 'num pick-alt-in is-dry' : 'num pick-alt-in'}>
        {snowQty(inches, units).text}
      </span>
    );
  };
  return (
    <div class="pick-alts-box">
      <h3 id="pick-alts-h" class="pick-more-h pick-alts-h">
        Next best
      </h3>
      <ol class="pick-alts" aria-labelledby="pick-alts-h">
        {alts.map((a) => (
          <li key={a.resort}>
            <span class="pick-alt-head">
              <b>{RESORTS[a.resort].name}</b>
              {alt(a.resort)}
              <span class="num pick-alt-net">
                {scoreText(a.net)}
                <small> score</small>
              </span>
            </span>
            <span class="pick-alt-why">{altReason(a.reasons)}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}

export function Actions({ r }: { r: PickResult }) {
  if (r.actions.length === 0) return null;
  return (
    <ul class="pick-actions">
      {r.actions.map((a) => (
        <li key={a.label}>
          <a class="pick-action" href={a.url} target="_blank" rel="noreferrer">
            {a.label} ↗
          </a>
        </li>
      ))}
    </ul>
  );
}
