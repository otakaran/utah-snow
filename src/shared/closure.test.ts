// Every banner of the review's table (4 real, 25 invented, 2026-12-08) plus earlier cases, with its verdict:
// true only for a whole-resort, all-day closure; when in doubt, not a closure.
import { describe, expect, it } from 'vitest';
import { closureNotice } from './closure.ts';

const NAMES = ['Deer Valley', 'Snowbasin', 'Snowbird', 'Solitude', 'Brighton', 'Alta'];
const nameIn = (t: string): string => NAMES.find((n) => t.includes(n)) ?? 'Brighton';

const TABLE: [string, boolean][] = [
  // real banners (Solitude, Brighton uphill, Alta parking, Brighton lot)
  ['Powderhorn chairlift is now open along with all trails in Wanderer Bowl.', false],
  [
    'RED (CLOSED): Uphill travel is currently prohibited across the resort. Please respect all closures and stay off the mountain until uphill travel status changes to GREEN.',
    false,
  ],
  ['Parking reservations are required Friday–Sunday from 8am–1pm.', false],
  ['The Brighton parking lot opens Daily at 7:00AM.', false],
  // invented
  ['Supreme is closed today for avalanche mitigation.', false],
  ['Mineral Basin closed', false],
  ['Mineral Basin is closed today due to wind', false],
  ['The resort is closed for the season. Thank you for a great winter!', false],
  ['Resort closed today due to wind', true],
  ['Resort closed today due to high winds', true],
  ['Uphill travel is closed', false],
  ['The parking lot is closed until 7 AM', false],
  ['Alta will not open today due to avalanche danger', true],
  ['Brighton will not open today.', true],
  ['We are closed today due to extreme weather.', true],
  ['Due to high winds, Solitude is closed today.', true],
  ['Snowbird is CLOSED today due to the road closure (SR-210 interlodge).', true],
  ['Lifts will not open until further notice due to interlodge.', true],
  ['No lifts are operating today.', true],
  ['All lifts closed today.', true],
  ['The mountain is closed to uphill traffic.', false],
  ['The mountain is closed to uphill travel today', false],
  ['Opening delayed: the resort will not open until 11 AM due to avalanche control.', false],
  ['We will not open the Tram today.', false],
  ['Night skiing is closed tonight.', false],
  ['Closed today: Great Western and Milly due to wind.', false],
  ['The Sterling Express is closed today', false],
  ['Deer Valley Resort is closed today due to power outage', true],
  ['Snowbasin Resort will be closed Monday, Jan 11 due to wind.', true],
  // earlier cases
  ['Collins is closed today for avalanche work.', false],
  ['All lifts are on a weather hold.', false],
  ['Parking is closed today after 10 AM.', false],
  ['All lifts are closed for the day.', true],
  ['The resort will remain closed today.', true],
  ['Lifts will open at 10:30 AM today.', false],
];

describe('closureNotice (a whole-resort, all-day closure only)', () => {
  it.each(TABLE)('%s -> %s', (text, want) => {
    expect(closureNotice([text], nameIn(text))).toBe(want);
  });

  it('reads each sentence on its own and tolerates no banners', () => {
    expect(closureNotice(['Lot opens at 7 AM. The resort is closed today due to wind.'], 'Alta')).toBe(true);
    expect(closureNotice(undefined, 'Alta')).toBe(false);
  });
});
