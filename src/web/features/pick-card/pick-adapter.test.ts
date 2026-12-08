// Evening mode (owner decision 2026-12-07): from today's last chair to midnight the card leads with tomorrow.
import { describe, expect, it } from 'vitest';
import { pick, pickTomorrow } from '../../../shared/pick/index.ts';
import { scenario } from '../../../shared/pick/test-snap.ts';
import type { LiftStatus, PickArgs, ResortSnapshot } from '../../../shared/types.ts';
import { cardPicks, flagResult, isEvening } from './pick-adapter.ts';

/** The card at Denver wall time `local` on the scenario's snapshot. */
function card(local: string, patch?: (args: PickArgs) => void) {
  const args = scenario(local, { tonight: { alta: 8 } });
  patch?.(args);
  const main = pick(args);
  return cardPicks(main, pickTomorrow(args), isEvening(args.snap, args.nowMs));
}

/** Snowbird in season with its real rows: Wilbere closes at 16:30, the beginner Chickadee (an outlier) at 17:00. */
function snowbirdRows(args: PickArgs): void {
  const row = (closesAt: string, name: string): LiftStatus => ({
    id: closesAt,
    name,
    state: 'scheduled',
    raw: '',
    opensAt: '09:00',
    closesAt,
  });
  const data = args.snap.resorts.snowbird.data as ResortSnapshot;
  data.season = 'open';
  data.lifts = {
    open: 0,
    hold: 0,
    scheduled: 2,
    total: 2,
    list: [row('15:45', 'Little Cloud'), row('16:30', 'Wilbere'), row('17:00', 'Chickadee')],
  };
}

describe('cardPicks: what the pick card leads with', () => {
  it('leads with today until the last chair (16:30 without in-season rows), then with tomorrow', () => {
    const four = card('2027-01-05 16:00');
    expect(four.shown?.mode).toBe('today');
    expect(four.side?.mode).toBe('tomorrow'); // the 15:00 outlook
    expect(four.recap).toBe(false);
    const late = card('2027-01-05 16:45');
    expect(late.shown).toMatchObject({ mode: 'tomorrow', date: '2027-01-06', pick: 'alta' });
    expect(late.side).toMatchObject({ mode: 'today', date: '2027-01-05' });
    expect(late.recap).toBe(true);
  });

  it("switches at 16:30 on Snowbird's real rows: the beginner chair's 17:00 does not count", () => {
    expect(card('2027-01-05 16:29', snowbirdRows).shown?.mode).toBe('today');
    expect(card('2027-01-05 16:30', snowbirdRows).shown?.mode).toBe('tomorrow');
  });

  it('rolls back to today at midnight', () => {
    const night = card('2027-01-05 23:59');
    expect(night.shown?.date).toBe('2027-01-06');
    const after = card('2027-01-06 00:01');
    expect(after.shown).toMatchObject({ mode: 'today', date: '2027-01-06' });
    expect(after.side).toBeNull();
  });

  it('shows a single Dec 27 answer on the trip eve: no recap of the preview, no duplicate outlook', () => {
    const outlook = card('2026-12-26 15:30');
    expect(outlook.shown).toMatchObject({ mode: 'preview', date: '2026-12-27' });
    expect(outlook.side).toBeNull();
    const eve = card('2026-12-26 17:00');
    expect(eve.shown).toMatchObject({ mode: 'tomorrow', date: '2026-12-27' });
    expect(eve.side).toBeNull();
  });

  it('stays on today on the last trip evening (no tomorrow run)', () => {
    const last = card('2027-01-31 18:00');
    expect(last.shown).toMatchObject({ mode: 'today', date: '2027-01-31' });
    expect(last.side).toBeNull();
    // Today's dead booking links are gone after 15:00 (actions.ts).
    expect(last.shown?.actions.some((a) => a.label.startsWith('Book'))).toBe(false);
  });

  it('falls back to 16:30 on a day with no resort in season', () => {
    const off = (args: PickArgs) => {
      for (const b of Object.values(args.snap.resorts)) if (b.data) b.data.season = 'preseason';
    };
    expect(card('2027-01-05 16:29', off).shown?.mode).toBe('today');
    expect(card('2027-01-05 16:30', off).shown?.mode).toBe('tomorrow');
  });
});

describe('flagResult: the ★ flags and the wall', () => {
  const flags = (local: string) => {
    const args = scenario(local, { tonight: { alta: 8 } });
    return flagResult(pick(args), pickTomorrow(args), isEvening(args.snap, args.nowMs));
  };

  it("follow tomorrow's run on the trip's eve after the last chair (one Dec 27 answer), today's otherwise", () => {
    expect(flags('2026-12-26 15:30')?.mode).toBe('preview');
    expect(flags('2026-12-26 17:00')).toMatchObject({ mode: 'tomorrow', date: '2026-12-27' });
    expect(flags('2027-01-05 21:00')).toMatchObject({ mode: 'today', date: '2027-01-05' }); // the wall stays on today
  });
});
