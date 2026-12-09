// Parking and reservation calendar (spec §4.7, Appendix C.7): evaluates config/parking.ts for one resort on one
// Denver date. Pure. Read by the resort page, the pick (busPen, Snowbird busy) and the tracker bookings row.
// `required` is the parking reservation only; Deer Valley's Ikon lift reservation is `liftReservation`. Also the
// next weekly parking release (tracker hint) and the per-car person ids of parking bookings ('*', '*2', '*3').
import { LIFT_RESERVATION } from '../../config/ikon.ts';
import { ASSUMED_HOLIDAYS, PARKING, type ParkingRule, type Price, type Reservation } from '../../config/parking.ts';
import { type LiftHours, RESORTS } from '../../config/resorts.ts';
import { type SoldOut, soldOutInForce } from './observe.ts';
import { addDays, daysBetween, formatLocalDate, localParts, times12, zonedToUtc } from './time.ts';
import type { ResortId } from './types.ts';

export interface ParkingDay {
  resort: ResortId;
  date: string; // Denver 'YYYY-MM-DD'
  weekday: number; // 0 = Sunday
  required: boolean; // a parking reservation is required
  liftReservation: boolean; // Deer Valley: Ikon lift reservation, every day
  soldOut: boolean; // Deer Valley lists the date's Ikon reservations as sold out (shared/observe.ts soldOutInForce)
  window: string | null; // when the reservation applies: '08:00–13:00', 'before 12:00'
  priceUsd: Price | null; // per car while required
  busy: boolean; // Fri–Sun or a holiday
  assumedHoliday: boolean; // busy only through ASSUMED_HOLIDAYS (C.7 †: the resort publishes no dates)
  nightRiding: boolean | null; // Brighton 16:00–21:00; null where there is none
  book: string | null; // booking link: parking, the DV lift reservation, or Snowbird's optional paid lots
  cancelBy: string | null;
  summary: string; // one line for chips and the head (clock times in 12 h form, like every note)
  notes: string[];
}

const A_SUNDAY = '1970-01-04';

/** Day of week of a local date, 0 = Sunday. */
export const weekday = (date: string): number => ((daysBetween(A_SUNDAY, date) % 7) + 7) % 7;

const isWeekend = (dow: number): boolean => dow === 5 || dow === 6 || dow === 0;

/** True when `date` is one of `spans`: 'YYYY-MM-DD' or an inclusive 'A..B' range. */
export function inSpans(date: string, spans: readonly string[]): boolean {
  return spans.some((s) => {
    const [a = '', b = a] = s.split('..');
    return date >= a && date <= b;
  });
}

function reservationOn(r: Reservation | null, date: string, dow: number): boolean {
  if (!r) return false;
  if (r.season && !inSpans(date, [r.season])) return false;
  if (r.except && inSpans(date, r.except)) return false;
  if (r.dates) return inSpans(date, r.dates);
  return (r.days === 'FRI_SAT_SUN' && isWeekend(dow)) || inSpans(date, r.holidays ?? []);
}

const windowOf = (r: Reservation | null): string | null =>
  r?.window ? r.window.replace('-', '–') : r?.before ? `before ${r.before}` : null;

const usd = (n: number): string => (n === 0 ? 'free' : `$${n}`);

/** '$25', or '$35 (1–3 in car) / free (4+)'. */
export function priceText(p: Price | null | undefined): string {
  if (p === null || p === undefined) return 'free';
  return typeof p === 'number' ? usd(p) : `${usd(p['1-3'])} (1–3 in car) / ${usd(p['4+'])} (4+)`;
}

function nightOn(id: ResortId, date: string, dow: number): boolean | null {
  const hours: LiftHours = RESORTS[id].liftHours;
  const n = hours.night;
  return n ? !n.noWeekdays.includes(dow) && !n.noDates.includes(date) : null;
}

/** 'Night riding 16:00–21:00' from the config night window (printed in 12 h form). */
function nightText(id: ResortId): string {
  const n = (RESORTS[id].liftHours as LiftHours).night;
  return n ? `Night riding ${n.open}–${n.close}` : 'Night riding';
}

const firstUrl = (s: string | undefined): string | null => /https?:\/\/\S+/.exec(s ?? '')?.[0] ?? null;

type Extra = Pick<ParkingDay, 'summary' | 'notes' | 'book' | 'cancelBy'>;

const reqText = (rule: ParkingRule, win: string | null): string =>
  `Reservation required${win ? ` ${win}` : ''} · ${priceText(rule.priceUsd)}`;

function extra(id: ResortId, rule: ParkingRule, d: ParkingDay, sold: SoldOut): Extra {
  const book = rule.book ?? null;
  const cancelBy = rule.cancelBy ?? null;
  const notes: string[] = [];
  const free = 'No reservation needed · free';
  switch (id) {
    case 'alta': {
      const e = rule.early && inSpans(d.date, [rule.early.season]) ? rule.early : null;
      const hol = isWeekend(d.weekday) || inSpans(d.date, rule.reservation?.holidays ?? []);
      if (e) {
        const price = usd(hol ? e.priceUsd.friSunHol : e.priceUsd.monThu);
        notes.push(
          `Before ${e.before}: Early Morning reservation ${price} (${e.from}–${e.before}; cancel by ${e.cancelBy})`,
        );
      }
      if (rule.fines && (d.required || e)) notes.push(`Fines: ${rule.fines}`); // never under "No reservation needed"
      const summary = d.required ? reqText(rule, d.window) : e ? 'No reservation after 08:00 · free' : free;
      return { summary, notes, book, cancelBy };
    }
    case 'brighton':
      if (rule.lotClosed) notes.push(`Lot closed ${rule.lotClosed.replace('-', '–')}`);
      notes.push(d.nightRiding ? nightText(id) : 'No night riding');
      if (rule.midweek && !d.required && d.weekday >= 1 && d.weekday <= 4) notes.push(rule.midweek);
      return { summary: d.required ? reqText(rule, d.window) : free, notes, book, cancelBy };
    case 'solitude':
      if (rule.lotOpens) notes.push(`Lot opens ${rule.lotOpens}${d.required ? '; free after 11:00' : ''}`);
      if (d.required) notes.push('4+ in the car is free, but the reservation is still required');
      return { summary: d.required ? reqText(rule, d.window) : free, notes, book, cancelBy };
    case 'snowbird': {
      const p = rule.paid;
      if (p) {
        notes.push(`Paid reservation lots (Wasatch Parking) before ${p.before}: ${p.prices}; cancel by ${p.refundBy}`);
      }
      if (rule.carpool) notes.push(rule.carpool);
      const tier = d.busy ? `Fri–Sun+Hol${d.assumedHoliday ? '†' : ''}` : 'Mon–Thu';
      const summary = `Free lots, first-come · ${tier}${d.busy ? ': fill early, arrive before 8' : ''}`;
      return { summary, notes, book: firstUrl(p?.book), cancelBy: null };
    }
    case 'deer-valley': {
      const lift = LIFT_RESERVATION['deer-valley'];
      if (d.soldOut) {
        const asOf = formatLocalDate(sold.asOf, 'md');
        notes.push(`Ikon reservations sold out (deervalley.com, ${asOf}): cancellations only`);
      }
      notes.push(
        `Parking: ${rule.parking ?? 'free first-come'}`,
        `Without a reservation: ${lift.noRes}`,
        `Late cancel or no-show: penalty (cancel by ${lift.cancelBy})`,
      );
      return {
        summary: 'Ikon lift reservation required · parking free',
        notes,
        book: lift.book,
        cancelBy: lift.cancelBy,
      };
    }
    case 'snowbasin': {
      const [busyText = '', weekdayText = ''] = (rule.carpool ?? '').split('; ');
      const tier = d.assumedHoliday ? '†' : '';
      return { summary: `Free · carpool: ${d.busy ? `${busyText}${tier}` : weekdayText}`, notes, book: null, cancelBy };
    }
  }
}

/**
 * The C.7 rule for `resort` on the Denver date `date` ('YYYY-MM-DD'). `sold`: Deer Valley's sold-out dates in force
 * (shared/observe.ts soldOutInForce with the snapshot's `dvSoldOut`); the default is config's, for callers that
 * never read `soldOut` or its note.
 */
export function parkingCal(resort: ResortId, date: string, sold: SoldOut = soldOutInForce(null, 0)): ParkingDay {
  const rule: ParkingRule = PARKING[resort];
  const dow = weekday(date);
  const published = rule.reservation?.holidays;
  const holiday = inSpans(date, published ?? ASSUMED_HOLIDAYS);
  const req = reservationOn(rule.reservation, date, dow);
  const day: ParkingDay = {
    resort,
    date,
    weekday: dow,
    required: req,
    liftReservation: resort === 'deer-valley',
    soldOut: resort === 'deer-valley' && inSpans(date, sold.spans),
    window: req ? windowOf(rule.reservation) : null,
    priceUsd: req ? (rule.priceUsd ?? null) : null,
    busy: isWeekend(dow) || holiday,
    assumedHoliday: !published && !isWeekend(dow) && holiday,
    nightRiding: nightOn(resort, date, dow),
    book: null,
    cancelBy: null,
    summary: '',
    notes: [],
  };
  const text = extra(resort, rule, day, sold);
  return { ...day, ...text, summary: times12(text.summary), notes: text.notes.map(times12) };
}

/**
 * Epoch ms of the resort's next weekly parking release (config `release`: Alta Sun 15:00, Brighton Mon 18:00,
 * Solitude Sun 18:00, Denver time) strictly after `nowMs`; null for resorts without one. Which trip date a release
 * covers is not published, so only the instant is known.
 */
export function nextRelease(resort: ResortId, nowMs: number): number | null {
  const rel = (PARKING[resort] as ParkingRule).release;
  const now = localParts(nowMs);
  if (!rel || !now) return null;
  let date = addDays(now.date, (rel.dow - now.weekday + 7) % 7);
  if (date === now.date && now.hm >= rel.at) date = addDays(date, 7);
  return zonedToUtc(`${date} ${rel.at}`);
}

/** Tracker person ids of per-car parking bookings: car 1 is '*', then '*2', '*3' (12 people at 5 seats a car). */
export const CAR_SLOTS = ['*', '*2', '*3'] as const;

/** The car number of a parking booking's person id ('*' -> 1, '*2' -> 2), or null for a person id. */
export function carOf(personId: string): number | null {
  const i = (CAR_SLOTS as readonly string[]).indexOf(personId);
  return i < 0 ? null : i + 1;
}
