/** One trading day of Nasdaq's own feed, every order of every stock. Nasdaq lets it be downloaded, not shared. */
export const ITCH_DAY = "https://emi.nasdaq.com/ITCH/Nasdaq%20ITCH/07302019.NASDAQ_ITCH50.gz";

/** The busiest stocks of the day, by messages that change the book. */
export const STOCKS = Number(Bun.env.STOCKS ?? 8);

/** Times each stock is matched from an empty book, to show how much the speed moves. */
export const ROUNDS = 3;

export const THREADS = [1, 2, 4, 8];

/** Orders sent through the database and the logs: enough for a steady rate, few enough to finish. */
export const DURABLE_ORDERS = Number(Bun.env.DURABLE_ORDERS ?? 100_000);
export const CONNECTIONS = [1, 8, 32];

/** Orders a second arriving at the engine, a busy stock's peak with room to spare. */
export const ARRIVALS_PER_SECOND = 100_000;
/** How long orders arrive at that rate when the log's delay is measured. */
export const ARRIVAL_SECONDS = 5;
/** Orders written with a disk flush each: a flush takes about a millisecond, so few are enough. */
export const FLUSH_EACH_ORDERS = Number(Bun.env.FLUSH_EACH_ORDERS ?? 10_000);
/** Most orders one flush of the log carries, so one flush cannot hold the rest back for long. */
export const BATCH_ORDERS = 4096;

/** How long the copy waits without a word from the primary before it takes over. */
export const SILENCE_MS = 100;
/** How long the primary runs before it is killed. */
export const KILL_AFTER_MS = 3_000;

/** The minute of the day that the clock test replays, from 10:00, in seconds since midnight. */
export const CLOCK_WINDOW_SECONDS = 60;
export const CLOCK_WINDOW_START = Number(Bun.env.CLOCK_WINDOW_START ?? 10 * 3600);
