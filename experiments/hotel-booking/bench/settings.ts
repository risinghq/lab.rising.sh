/** The hotel bookings of Antonio, Almeida and Nunes (Data in Brief, 2019), CC BY 4.0, as TidyTuesday serves them. */
export const HOTEL_BOOKINGS = "https://raw.githubusercontent.com/rfordatascience/tidytuesday/master/data/2020/2020-02-11/hotels.csv";

export const CITIES = 100;
export const HOTELS_PER_CITY = 50;
export const ROOM_TYPES_PER_HOTEL = 4;
export const NIGHTS = 365;
export const ROOM_TYPES = CITIES * HOTELS_PER_CITY * ROOM_TYPES_PER_HOTEL;

/** The kind of room that every guest of the contention run wants, and its first nights. */
export const CONTENDED = { roomType: 1, rooms: 20, nights: 14 };
export const CONTENTION = {
  connections: 64,
  rounds: Number(Bun.env.ROUNDS ?? 20),
  longestStay: 7,
  /** A guest gives up after this many full answers in a row. */
  givesUpAfter: 5,
  /** A booking that deadlocks is tried again this many times. */
  retries: 3,
};

export const SEARCH = {
  seconds: Number(Bun.env.PHASE_SECONDS ?? 15),
  /** Bookings arrive at this rate whatever the searches do. */
  bookingsPerSecond: 500,
  bookingConnections: 32,
  searchConnections: 32,
  longestStay: 7,
  /** One search in this many ends in a booking of its first result. */
  booksOneIn: 10,
  lagEveryMs: 100,
};

export const OVERBOOKING = {
  hotel: "City Hotel",
  /** The busiest night of the City Hotel held 226 guests. A smaller hotel turns some of them away. */
  rooms: [180, 200],
  shares: [0, 0.01, 0.02, 0.03, 0.05, 0.1, 0.2],
};
