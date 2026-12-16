/** One booking that a hotel took, with days counted from 1970-01-01. */
export interface HotelBooking {
  bookedOn: number;
  firstNight: number;
  nights: number;
  /** The day the guest canceled, or null when they did not. */
  canceledOn: number | null;
  /** The guest came and stayed. A guest who neither came nor canceled still held the room. */
  stayed: boolean;
}

export interface Replay {
  /** Bookings may be held up to this many times the rooms on any night. */
  share: number;
  booked: number;
  refused: number;
  /** Nights that a guest slept in a room. */
  roomNightsStayed: number;
  /** Nights that a guest came and found no room, and the hotel sent them elsewhere. */
  roomNightsWalked: number;
  nightsWithAWalk: number;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The bookings of one hotel in the CSV of Antonio, Almeida and Nunes (2019). */
export function parseBookings(csv: string, hotel: string): HotelBooking[] {
  const [head, ...lines] = csv.trim().split("\n");
  const columns = head!.split(",");
  const at = (name: string) => {
    const i = columns.indexOf(name);
    if (i < 0) throw new Error(`The CSV has no column ${name}`);
    return i;
  };
  const [name, lead, year, month, day, weekend, week, status, statusDate] = [
    "hotel", "lead_time", "arrival_date_year", "arrival_date_month", "arrival_date_day_of_month",
    "stays_in_weekend_nights", "stays_in_week_nights", "reservation_status", "reservation_status_date",
  ].map(at) as number[];
  const bookings: HotelBooking[] = [];
  for (const line of lines) {
    const cells = line.split(",");
    if (cells[name!] !== hotel) continue;
    const nights = Number(cells[weekend!]) + Number(cells[week!]);
    if (nights === 0) continue;
    const firstNight = daysOf(Number(cells[year!]), MONTHS.indexOf(cells[month!]!), Number(cells[day!]));
    const canceled = cells[status!] === "Canceled";
    bookings.push({
      bookedOn: firstNight - Number(cells[lead!]),
      firstNight,
      nights,
      canceledOn: canceled ? Math.round(Date.parse(cells[statusDate!]!) / 86_400_000) : null,
      stayed: cells[status!] === "Check-Out",
    });
  }
  return bookings;
}

/**
 * Takes the bookings again, day by day, with a different limit. Each day the cancellations of that
 * day free their nights first, then the new bookings come in the order of the file. A booking is
 * taken when every one of its nights holds fewer than rooms × (1 + share).
 */
export function replay(bookings: HotelBooking[], rooms: number, share: number): Replay {
  const limit = Math.floor(rooms * (1 + share));
  const byDay = new Map<number, { cancels: HotelBooking[]; arrivals: HotelBooking[] }>();
  const dayOf = (d: number) => byDay.get(d) ?? byDay.set(d, { cancels: [], arrivals: [] }).get(d)!;
  for (const booking of bookings) dayOf(booking.bookedOn).arrivals.push(booking);

  const held = new Map<number, number>();
  const taken = new Set<HotelBooking>();
  const nights = (b: HotelBooking) => Array.from({ length: b.nights }, (_, i) => b.firstNight + i);
  const add = (b: HotelBooking, by: number) => {
    for (const night of nights(b)) held.set(night, (held.get(night) ?? 0) + by);
  };
  let refused = 0;
  const days = bookings.flatMap((b) => [b.bookedOn, b.canceledOn ?? b.bookedOn]);
  const [first, last] = [Math.min(...days), Math.max(...days) + 1];
  for (let day = first; day <= last; day++) {
    const { cancels, arrivals } = byDay.get(day) ?? { cancels: [], arrivals: [] };
    for (const booking of cancels) add(booking, -1);
    for (const booking of arrivals) {
      if (nights(booking).some((night) => (held.get(night) ?? 0) >= limit)) {
        refused++;
        continue;
      }
      add(booking, 1);
      taken.add(booking);
      // A guest who cancels on the day they booked frees the nights after the other bookings of that day.
      if (booking.canceledOn !== null) dayOf(Math.max(booking.canceledOn, day + 1)).cancels.push(booking);
    }
  }

  const guests = new Map<number, number>();
  for (const booking of taken)
    if (booking.stayed) for (const night of nights(booking)) guests.set(night, (guests.get(night) ?? 0) + 1);
  let roomNightsStayed = 0;
  let roomNightsWalked = 0;
  let nightsWithAWalk = 0;
  for (const count of guests.values()) {
    roomNightsStayed += Math.min(count, rooms);
    roomNightsWalked += Math.max(0, count - rooms);
    if (count > rooms) nightsWithAWalk++;
  }
  return { share, booked: taken.size, refused, roomNightsStayed, roomNightsWalked, nightsWithAWalk };
}

const daysOf = (year: number, month: number, day: number) => Math.round(Date.UTC(year, month, day) / 86_400_000);
