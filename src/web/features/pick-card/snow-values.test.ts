import { describe, expect, it } from 'vitest';
import { pick, pickTomorrow } from '../../../shared/pick/index.ts';
import { scenario } from '../../../shared/pick/test-snap.ts';
import type { ResortSnapshot } from '../../../shared/types.ts';
import { overnightFor } from './snow-values.ts';

describe('overnightFor', () => {
  it('an excluded resort keeps its own figure on the ridge (pick#14): DV without reservations', () => {
    const args = scenario('2027-01-06 07:00', { o: { 'deer-valley': 4 }, bookings: [] });
    const dv = args.snap.resorts['deer-valley'].data as ResortSnapshot;
    dv.snow.reportIsToday = false; // no report today: the pick's input fills in
    const res = pick(args);
    expect(res.excluded.map((x) => x.resort)).toContain('deer-valley');
    expect(overnightFor(args.snap, res, 'deer-valley', args.nowMs)).toEqual({ inches: 0, note: 'forecast' });
  });

  it('drops a pre-midnight report after midnight (pick#10)', () => {
    const args = scenario('2027-01-06 00:30', { o: { alta: 9 } });
    const alta = args.snap.resorts.alta.data as ResortSnapshot;
    alta.snow.reportAt = '2027-01-05T16:00:00-07:00';
    expect(overnightFor(args.snap, null, 'alta', args.nowMs).inches).toBeNull();
  });

  it("shows tonight's undiscounted NWS forecast for a tomorrow run", () => {
    const args = scenario('2027-01-05 19:00', { o: { alta: 3 }, tonight: { alta: 10 } });
    const t = pickTomorrow(args);
    expect(overnightFor(args.snap, t, 'alta', args.nowMs)).toEqual({ inches: 10, note: 'forecast' });
  });
});
