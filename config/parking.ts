// Parking reservation rules keyed by ResortId (spec §4.7, Appendix C.7). parkingCal() in src/shared/parking.ts
// evaluates them; the resort page prints `releases` and `limits`, and `release` (the weekly drop) gives the tracker's
// "next release" hint through nextRelease(). Date ranges are 'A..B', inclusive. Official pages read 2026-12-07.
// Deer Valley's Ikon lift reservation lives in config/ikon.ts (LIFT_RESERVATION).
import type { ResortId } from '../src/shared/types.ts';

export interface Reservation {
  days?: 'FRI_SAT_SUN';
  holidays?: readonly string[];
  dates?: readonly string[]; // explicit required dates (Solitude)
  except?: readonly string[];
  season?: string;
  window?: string; // HH:MM-HH:MM when required
  before?: string; // required before HH:MM
}
export type Price = number | { '1-3': number; '4+': number }; // per car, by people in the car
/** The weekly inventory drop (Denver time; 0 = Sunday), plus the smaller drops the day before or the day of. */
export interface Release {
  dow: number;
  at: string; // HH:MM
  dayBefore?: readonly string[];
  dayOf?: string;
}
export interface ParkingRule {
  reservation: Reservation | null;
  priceUsd?: Price;
  early?: {
    season: string;
    before: string;
    from: string;
    priceUsd: { monThu: number; friSunHol: number };
    cancelBy: string;
    url: string;
  };
  book?: string;
  cancelBy?: string;
  fines?: string;
  releases?: string;
  release?: Release;
  limits?: string;
  lotClosed?: string;
  lotOpens?: string;
  midweek?: string; // optional paid spot on non-holiday Mon-Thu
  freeLots?: boolean;
  busy?: 'FRI_SAT_SUN_HOL';
  paid?: { book: string; prices: string; before: string; refundBy: string };
  parking?: string;
  carpool?: string;
}

export const PARKING = {
  alta: {
    reservation: {
      days: 'FRI_SAT_SUN',
      holidays: ['2026-12-18..2027-01-03', '2027-01-18', '2027-02-15'],
      season: '2026-12-11..2027-04-04',
      window: '08:00-13:00',
    },
    priceUsd: 25,
    // altaearlyparking.com: an Early Morning reservation every day before 08:00, Dec 11 - Apr 4.
    early: {
      season: '2026-12-11..2027-04-04',
      before: '08:00',
      from: '06:00',
      priceUsd: { monThu: 15, friSunHol: 25 },
      cancelBy: '06:00',
      url: 'https://www.altaearlyparking.com/',
    },
    book: 'https://reserve.altaparking.com/',
    cancelBy: '08:00',
    fines: 'no-res $150; 2nd+ no-show $100',
    releases: 'open now (partial fall release); more Sundays 15:00 MT for the next weekend/holiday',
    release: { dow: 0, at: '15:00' },
    limits: 'max 4 active per account; cancellations reopen spots daily; rental car: plate RENTAL, update later',
  },
  brighton: {
    reservation: {
      days: 'FRI_SAT_SUN',
      holidays: ['2026-12-18..2027-01-03', '2027-01-16..2027-01-19', '2027-02-13..2027-02-16'],
      except: ['2026-12-25'],
      season: '2026-12-04..2027-04-18',
      before: '12:00',
    },
    priceUsd: { '1-3': 25, '4+': 10 },
    lotClosed: '00:00-07:00',
    midweek: 'Preferred midweek spot $25 (Explorer Lot, held until 11:00)',
    book: 'https://reserve.inflowparking.com/qr/ParkBrightonResort/welcome',
    cancelBy: '08:00',
    releases: 'weekend inventory Mondays 18:00 MT; remainder the day before at 08:00 MT and 14:00 MT',
    release: { dow: 1, at: '18:00', dayBefore: ['08:00', '14:00'] },
    limits: 'max 5 reservations per plate, 2 plates per profile',
  },
  solitude: {
    reservation: {
      dates: [
        '2026-12-18',
        '2026-12-19',
        '2026-12-20',
        '2026-12-25..2026-12-31',
        '2027-01-01..2027-01-03',
        '2027-01-08..2027-01-10',
        '2027-01-15..2027-01-18',
        '2027-01-22..2027-01-24',
        '2027-01-29..2027-01-31',
      ],
      before: '11:00',
    },
    priceUsd: { '1-3': 35, '4+': 0 }, // 4+ is free but the reservation is still required
    lotOpens: '07:00',
    book: 'https://reservenski.parksolitude.com/',
    cancelBy: '06:00',
    releases: 'Sundays 18:00 MT for the next weekend; day-of 06:00 MT (cancellations)',
    release: { dow: 0, at: '18:00', dayOf: '06:00' },
    limits: 'single-day users hold max 3 days at a time: split bookings across drivers',
  },
  snowbird: {
    reservation: null,
    freeLots: true, // first-come
    busy: 'FRI_SAT_SUN_HOL',
    paid: {
      book: 'https://snowbird.wasatchparking.com/',
      prices: 'from $30, varies by date and lot',
      before: '13:00',
      refundBy: '07:00', // cancel or reschedule until then; a missed reservation is not refunded
    },
    carpool: '3+ in the car: carpool-only spots in Main, Upper Gad Valley, Entry 1 and Superior lots (first-come)',
  },
  'deer-valley': {
    reservation: null,
    parking:
      'free at Snow Park / East Village; when full → Richardson Flat P&R + free 8 Express bus (~20 min); 3+ in the car: Lot 2 on weekends/holidays',
  },
  snowbasin: {
    reservation: null,
    carpool: "Earl's A-E 3+ until 11:00 weekends/holidays; weekdays Lot A carpool-only",
  },
} as const satisfies Record<ResortId, ParkingRule>;

// Snowbird/Snowbasin "busy" flags; neither resort publishes holiday dates.
export const ASSUMED_HOLIDAYS = ['2026-12-25..2027-01-03', '2027-01-18'] as const;

// UTA ski bus (C.7): free with Ikon; the fallback when required parking is not booked (STRATEGY.busPen).
// `nearBase`: the one line per corridor to suggest (alta.com/getting-here/ski-bus, 2026-12-07); 994 and CS1 start
// elsewhere (Sandy, Fort Union TRAX).
export const UTA_SKI_BUS = {
  from: '2026-12-06',
  routes: { bcc: ['972'], lcc: ['994', 'CS1', 'CS2'], snowbasin: ['675', '677'] },
  stops: ['6200 S Wasatch P&R', 'BCC P&R'],
  nearBase: {
    lcc: 'CS2 from 6200 S Wasatch P&R, every 30 min',
    bcc: '972 from 6200 S Wasatch P&R',
    snowbasin: '675/677',
  },
} as const;
