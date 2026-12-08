// The pick card's collapsed block (spec §8.2): crew chips (who is going on the shown day: today, or tomorrow once
// the evening card leads with it; before the trip, who the preview counts), excluded resorts with their reasons (a booking URL in a reason is a link), the
// one-line score explainer and the inputs footnote (each source by name with its age). The summary counts what is
// inside, stale inputs as a chip.
import { RESORTS } from '../../../../config/resorts.ts';
import type { PickResult } from '../../../shared/types.ts';
import { units } from '../../data/settings.ts';
import { serverNow } from '../../data/snapshot.ts';
import { people } from '../../data/tracker.ts';
import { sourceLabel } from '../../lib/source-label.ts';
import { FreshnessBadge } from '../../ui/FreshnessBadge.tsx';
import { crewHeading, scoreExplainer } from './labels.ts';
import { chipDate, crewIdsOn, toggleCrew } from './prefs.ts';

const URL_RE = /(https?:\/\/[^\s)]+)/;

/** A reason with its URL as a link named by its host ('account.ikonpass.com ↗'). */
function Linked({ text }: { text: string }) {
  const parts = text.split(URL_RE);
  return (
    <>
      {parts.map((p, i) =>
        URL_RE.test(p) ? (
          <a key={p} href={p} target="_blank" rel="noreferrer">
            {new URL(p).host} ↗
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

function CrewChips({ date, heading }: { date: string; heading: string }) {
  const going = crewIdsOn(date);
  return (
    <>
      <h3 class="pick-more-h">{heading}</h3>
      <div class="pick-crew">
        {people.value.map((p) => (
          <button
            key={p.id}
            type="button"
            class="pick-chip"
            aria-pressed={going.includes(p.id)}
            onClick={() => toggleCrew(p.id, date)}
          >
            <span aria-hidden="true">{going.includes(p.id) ? '✓' : '+'}</span> {p.name}
            {p.mode === 'board' ? ' · board' : ''}
          </button>
        ))}
      </div>
    </>
  );
}

export function PickMore({ r }: { r: PickResult }) {
  const stale = r.inputs.filter((i) => i.status === 'amber' || i.status === 'red').length;
  const showCrew = r.scope === 'crew' && people.value.length > 0;
  const date = chipDate(r, serverNow.value);
  const parts = [
    showCrew ? `Crew ${crewIdsOn(date).length}` : null,
    r.excluded.length > 0 ? `${r.excluded.length} excluded` : null,
    'inputs',
  ].filter(Boolean);
  return (
    <details class="pick-more">
      <summary class="disclosure">
        <span>{parts.join(' · ')}</span>
        {stale > 0 ? (
          <span class="pick-stale">
            <span aria-hidden="true">◌</span> {stale} stale
          </span>
        ) : null}
      </summary>
      <div class="pick-more-body">
        {showCrew ? <CrewChips date={date} heading={crewHeading(r)} /> : null}
        {r.excluded.length > 0 ? (
          <>
            <h3 class="pick-more-h">Excluded</h3>
            <ul>
              {r.excluded.map((x) => (
                <li key={x.resort}>
                  <b>{RESORTS[x.resort].name}</b> – <Linked text={x.reasons.join('; ')} />
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <p data-testid="pick-explainer">{scoreExplainer(units.value)}</p>
        <h3 class="pick-more-h">Inputs</h3>
        {r.inputs.length === 0 ? (
          <p>Sources not reported yet.</p>
        ) : (
          <ul class="pick-inputs">
            {r.inputs.map((i) => (
              <li key={i.source}>
                <span title={i.source}>{sourceLabel(i.source)}</span>
                <FreshnessBadge badge={i.status} age={i.ageMin} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
