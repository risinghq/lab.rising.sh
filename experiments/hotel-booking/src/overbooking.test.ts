import { describe, expect, test } from "bun:test";
import { parseBookings, replay, type HotelBooking } from "./overbooking";

const booking = (bookedOn: number, firstNight: number, nights: number, canceledOn: number | null, stayed = canceledOn === null): HotelBooking => ({
  bookedOn,
  firstNight,
  nights,
  canceledOn,
  stayed,
});

describe("replay", () => {
  // Two rooms on night 10. Three guests book it; the second cancels on day 5, the fourth books on day 6.
  const bookings = [booking(1, 10, 1, null), booking(2, 10, 1, 5), booking(3, 10, 1, null), booking(6, 10, 1, null)];

  test("without overbooking, a canceled room is sold again and nobody is walked", () => {
    expect(replay(bookings, 2, 0)).toEqual({
      share: 0,
      booked: 3,
      refused: 1,
      roomNightsStayed: 2,
      roomNightsWalked: 0,
      nightsWithAWalk: 0,
    });
  });

  test("overbooking takes the refused guest, and one guest too many is walked", () => {
    expect(replay(bookings, 2, 0.5)).toMatchObject({ booked: 4, refused: 0, roomNightsStayed: 2, roomNightsWalked: 1, nightsWithAWalk: 1 });
  });

  test("a guest who never came holds the room but is not walked", () => {
    const noShow = [booking(1, 10, 2, null, false), booking(2, 10, 2, null)];
    expect(replay(noShow, 1, 1)).toMatchObject({ booked: 2, roomNightsStayed: 2, roomNightsWalked: 0 });
  });

  test("a stay is refused when any one of its nights is full", () => {
    const stays = [booking(1, 11, 1, null), booking(2, 10, 3, null)];
    expect(replay(stays, 1, 0)).toMatchObject({ booked: 1, refused: 1 });
  });
});

test("parseBookings reads the arrival, the lead time and the cancellation day", () => {
  const csv = [
    "hotel,is_canceled,lead_time,arrival_date_year,arrival_date_month,arrival_date_day_of_month,stays_in_weekend_nights,stays_in_week_nights,reservation_status,reservation_status_date",
    "City Hotel,1,10,2016,March,15,1,2,Canceled,2016-03-01",
    "City Hotel,0,0,2016,March,15,0,0,Check-Out,2016-03-15",
    "Resort Hotel,0,5,2016,March,15,0,1,Check-Out,2016-03-16",
    "City Hotel,0,3,2016,March,15,0,1,No-Show,2016-03-15",
  ].join("\n");
  const march15 = Date.UTC(2016, 2, 15) / 86_400_000;
  expect(parseBookings(csv, "City Hotel")).toEqual([
    { bookedOn: march15 - 10, firstNight: march15, nights: 3, canceledOn: march15 - 14, stayed: false },
    { bookedOn: march15 - 3, firstNight: march15, nights: 1, canceledOn: null, stayed: false },
  ]);
});
