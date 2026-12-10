// The briefing head's storm teaser: one line when the week ahead holds a real storm, built from the same rows and
// leader as the §06 "Most snow" line (conditions week-rows). The number counts only the days the line names (the run
// of snowy days around the leader's peak), so a second storm later in the week never inflates it. Pure; text out.
import { STRATEGY } from '../../../../config/strategy.ts';
import { formatLocalDate } from '../../../shared/time.ts';
import type { Units } from '../../../shared/units.ts';
import { range, stormSpan, type WeekRow, weekLeader } from '../conditions/index.ts';

/** A storm is worth the line when its summit snow reaches the pick's "good" tier (6″). */
export const STORM_IN = STRATEGY.tiers.good;

const dayName = (date: string, today: string): string =>
  date === today ? 'today' : formatLocalDate(date, 'weekday') || date;

/** 'Storm Wed–Thu · Alta 11–22″' (base to summit over those days); null without a storm or NWS rows. */
export function stormLine(rows: readonly WeekRow[], today: string, units: Units): string | null {
  const leader = weekLeader(rows);
  const row = leader ? rows.find((r) => r.id === leader.id) : undefined;
  const span = row ? stormSpan(row) : null;
  if (!leader || !span || (span.summitIn ?? 0) < STORM_IN) return null;
  const when =
    span.from === span.to ? dayName(span.from, today) : `${dayName(span.from, today)}–${dayName(span.to, today)}`;
  return `Storm ${when} · ${leader.name} ${range('snow', [span.baseIn, span.summitIn], units)}`;
}
