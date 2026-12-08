// The slot under the pick (spec §8.2, §10.3). From 15:00 on the eve of a trip day: "Tomorrow outlook
// (forecast-based)", forecast only (no live roads, holds or avalanche danger). From the last chair, when the card
// itself leads with tomorrow, it recaps today's pick in one line instead (none on the trip's eve: the preview
// covered the same day).
import { RESORTS } from '../../../../config/resorts.ts';
import { formatLocalDate } from '../../../shared/time.ts';
import { scoreText, TIER_LABEL } from './labels.ts';
import { sidePick } from './use-pick.ts';

export function TomorrowOutlook() {
  const { r: t, recap } = sidePick.value;
  if (!t?.pick) return null;
  const top = t.ranked.find((x) => x.resort === t.pick);
  const day = formatLocalDate(t.date, 'short');
  return (
    <aside class="pick-tomorrow" aria-labelledby="pick-tomorrow-h" data-testid="pick-tomorrow">
      <h3 id="pick-tomorrow-h" class="pick-more-h">
        {recap ? `Today's pick · ${day}` : `Tomorrow outlook (forecast-based) · ${day}`}
      </h3>
      <p class="pick-tomorrow-line">
        <b>{RESORTS[t.pick].name}</b>
        {t.tier ? <span class="pick-tier pick-tier--sm">{TIER_LABEL[t.tier]}</span> : null}
        {top ? (
          <span class="num">
            {scoreText(top.net)}
            <small> score</small>
          </span>
        ) : null}
      </p>
      {!recap && top?.reasons[0] ? <p class="pick-tomorrow-why">{top.reasons[0]}</p> : null}
    </aside>
  );
}
