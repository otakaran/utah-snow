// The briefing head's storm teaser: one line when the week ahead holds real snow, built from the same rows and
// leader as the §06 "Most snow" line (conditions week-rows), so the two never disagree. Pure; imperial in, text out.
import { STRATEGY } from '../../../../config/strategy.ts';
import { formatLocalDate } from '../../../shared/time.ts';
import { stormSpan, type WeekRow, weekLeader } from '../conditions/index.ts';

/** A week is stormy when its leader's summit total reaches the pick's "good" tier (6″). */
export const STORM_WEEK_IN = STRATEGY.tiers.good;

const dayName = (date: string, today: string): string =>
  date === today ? 'today' : formatLocalDate(date, 'weekday') || date;

/** 'Storm Wed–Thu · Alta 11–17″'; null on a dry or light week, or without NWS rows. */
export function stormLine(rows: readonly WeekRow[], today: string): string | null {
  const leader = weekLeader(rows);
  const row = leader ? rows.find((r) => r.id === leader.id) : undefined;
  if (!leader || !row || (row.total.summitIn ?? 0) < STORM_WEEK_IN) return null;
  const span = stormSpan(row);
  const when = span
    ? span.from === span.to
      ? dayName(span.from, today)
      : `${dayName(span.from, today)}–${dayName(span.to, today)}`
    : null;
  return `Storm${when ? ` ${when}` : ''} · ${leader.name} ${leader.text}`;
}
