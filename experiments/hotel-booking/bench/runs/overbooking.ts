import { parseBookings, replay } from "../../src/overbooking";
import type { Lab } from "../lab";
import { OVERBOOKING } from "../settings";

/** Replays a real hotel's bookings and cancellations against a room count, overbooking by each share. */
export async function overbooking(lab: Lab) {
  const bookings = parseBookings(await lab.hotelBookings(), OVERBOOKING.hotel);
  const canceled = bookings.filter((b) => b.canceledOn !== null);
  const daysAhead = canceled.map((b) => b.firstNight - b.canceledOn!).sort((a, b) => a - b);
  const at = (share: number) => daysAhead[Math.floor(share * (daysAhead.length - 1))];
  return {
    hotel: OVERBOOKING.hotel,
    bookings: bookings.length,
    canceled: canceled.length,
    noShows: bookings.filter((b) => b.canceledOn === null && !b.stayed).length,
    cancelDaysAhead: { p10: at(0.1), p25: at(0.25), p50: at(0.5), p75: at(0.75) },
    canceledWithinADay: daysAhead.filter((d) => d <= 1).length,
    replays: OVERBOOKING.rooms.flatMap((rooms) =>
      OVERBOOKING.shares.map((share) => ({ rooms, ...replay(bookings, rooms, share) })),
    ),
  };
}
