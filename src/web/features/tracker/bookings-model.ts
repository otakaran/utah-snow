// Pure helpers for the bookings section (spec §9.5): labels, booking links and "required" hints from parkingCal
// (src/shared/parking.ts, config/parking.ts), and the reservations the recorded days still need.
import { SEATS_PER_CAR } from '../../../../config/strategy.ts';
import { type SoldOut, soldOutInForce } from '../../../shared/observe.ts';
import { CAR_SLOTS, carOf, nextRelease, parkingCal } from '../../../shared/parking.ts';
import { formatClock, formatLocalDate, localDate, times12 } from '../../../shared/time.ts';
import type { BookingKind, ResortId, TrackerResort } from '../../../shared/types.ts';

export const BOOKING_KINDS: readonly BookingKind[] = [
  'dv-lift',
  'alta-parking',
  'brighton-parking',
  'solitude-parking',
  'snowbird-parking',
];

export const BOOKING_LABEL: Record<BookingKind, string> = {
  'dv-lift': 'Deer Valley Ikon reservation',
  'alta-parking': 'Alta parking',
  'brighton-parking': 'Brighton parking',
  'solitude-parking': 'Solitude parking',
  'snowbird-parking': 'Snowbird paid parking',
};

const RESORT_OF: Record<BookingKind, ResortId> = {
  'dv-lift': 'deer-valley',
  'alta-parking': 'alta',
  'brighton-parking': 'brighton',
  'solitude-parking': 'solitude',
  'snowbird-parking': 'snowbird',
};

/** dv-lift is per person; parking is per car ('*', '*2', '*3'). */
export const perPerson = (kind: BookingKind): boolean => kind === 'dv-lift';

/** Where to book `kind` (the DV Ikon page, or the resort's parking site), or null. */
export const bookingUrl = (kind: BookingKind, date: string): string | null => parkingCal(RESORT_OF[kind], date).book;

const CONFIG_SOLD = soldOutInForce(null, 0); // tests and callers without a snapshot

/** 'Required 8:00 AM–1:00 PM' when a reservation is needed on `date` (DV every day; sold-out DV dates say so), else null. */
export function requiredHint(kind: BookingKind, date: string, sold: SoldOut = CONFIG_SOLD): string | null {
  const cal = parkingCal(RESORT_OF[kind], date, sold);
  if (kind === 'dv-lift') {
    if (!cal.liftReservation) return null;
    return cal.soldOut ? 'Sold out – watch Ikon for cancellations' : 'Required every day';
  }
  return cal.required ? times12(`Required${cal.window ? ` ${cal.window}` : ''}`) : null;
}

/** Parking kinds a tracker resort uses ('alta-snowbird' parks once, at Alta). */
const PARKING_FOR: Partial<Record<TrackerResort, BookingKind>> = {
  alta: 'alta-parking',
  'alta-snowbird': 'alta-parking',
  brighton: 'brighton-parking',
  solitude: 'solitude-parking',
};

/** ' · car 2' for a parking slot; car 1 ('*') is named only when `several` cars are booked; '' for person ids. */
export function carText(personId: string, several = false): string {
  const car = carOf(personId);
  return car !== null && (car > 1 || several) ? ` · car ${car}` : '';
}

/**
 * 'next release Sun 3:00 PM MT' for a parking kind whose resort drops inventory weekly (Alta, Brighton, Solitude),
 * while that release still comes before `date`; else null. Which release covers which date is not published.
 */
export function releaseHint(kind: BookingKind, date: string, nowMs: number): string | null {
  const at = kind === 'dv-lift' ? null : nextRelease(RESORT_OF[kind], nowMs);
  if (at === null || localDate(at) >= date) return null;
  return `next release ${formatLocalDate(at, 'weekday')} ${formatClock(at)} MT`;
}

export interface Need {
  date: string;
  kind: BookingKind;
  personId: string; // a person (dv-lift) or the car slot ('*', '*2', '*3')
  car: number | null; // the car to name ('car 2') once the day needs or has more than one; else null
  who: string; // person names the booking covers
  hint: string;
  url: string | null;
}

interface DayLike {
  personId: string;
  date: string;
  resortId: TrackerResort;
}

const byDate = (a: Need, b: Need): number => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

/**
 * Reservations still missing from today on: a DV Ikon reservation per person on a Deer Valley day, and car parking
 * where parkingCal says it is required (Alta, Brighton, Solitude): one per SEATS_PER_CAR people at that resort that
 * day ('*', '*2', '*3'), each missing car listed. Sorted by date.
 */
export function missingBookings(
  people: readonly { id: string; name: string }[],
  days: readonly DayLike[],
  booked: readonly { date: string; kind: BookingKind; personId: string }[],
  today: string,
  sold: SoldOut = CONFIG_SOLD, // Deer Valley's sold-out dates in force (data/snapshot.ts dvSoldOut)
): Need[] {
  const name = new Map(people.map((p) => [p.id, p.name]));
  const has = new Set(booked.map((b) => `${b.date}|${b.kind}|${b.personId}`));
  const crews = new Map<string, { date: string; kind: BookingKind; hint: string; names: string[] }>();
  const out: Need[] = [];
  for (const d of days) {
    const who = name.get(d.personId);
    if (who === undefined || d.date < today) continue;
    if (d.resortId === 'deer-valley' && !has.has(`${d.date}|dv-lift|${d.personId}`)) {
      const url = bookingUrl('dv-lift', d.date);
      const hint = requiredHint('dv-lift', d.date, sold) ?? 'Required every day';
      out.push({ date: d.date, kind: 'dv-lift', personId: d.personId, car: null, who, hint, url });
    }
    const kind = PARKING_FOR[d.resortId];
    const hint = kind ? requiredHint(kind, d.date, sold) : null;
    if (!kind || !hint) continue;
    const key = `${d.date}|${kind}`;
    const crew = crews.get(key);
    if (crew) crew.names.push(who);
    else crews.set(key, { date: d.date, kind, hint, names: [who] });
  }
  for (const c of crews.values()) {
    const cars = Math.min(CAR_SLOTS.length, Math.ceil(c.names.length / SEATS_PER_CAR));
    const free = freeCarSlots(booked, c.date, c.kind);
    const missing = cars - (CAR_SLOTS.length - free.length); // any recorded car counts, whatever its slot
    const multi = cars > 1 || free.length < CAR_SLOTS.length; // then every row names its car
    for (const slot of free.slice(0, Math.max(0, missing))) {
      const url = bookingUrl(c.kind, c.date);
      const car = multi ? carOf(slot) : null;
      out.push({ date: c.date, kind: c.kind, personId: slot, car, who: c.names.join(', '), hint: c.hint, url });
    }
  }
  return out.sort(byDate);
}

/** Car slots with no parking booking of `kind` on `date`, in order ('*', '*2', '*3'). */
export function freeCarSlots(
  booked: readonly { date: string; kind: BookingKind; personId: string }[],
  date: string,
  kind: BookingKind,
): string[] {
  const taken = new Set(booked.filter((b) => b.date === date && b.kind === kind).map((b) => b.personId));
  return CAR_SLOTS.filter((s) => !taken.has(s));
}
