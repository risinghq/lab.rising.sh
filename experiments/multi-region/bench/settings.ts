/**
 * Round trips between Azure regions, in milliseconds, from the side that
 * opens the connection: the median over the 30 days to 30 July 2026, from
 * Microsoft's "Azure network round-trip latency statistics" (CC BY 4.0).
 * Virginia is East US, Iowa is Central US, Tokyo is Japan East and Amsterdam
 * is West Europe.
 */
export const ROUND_TRIP_MS = {
  iowaToVirginia: 29,
  tokyoToVirginia: 162,
  virginiaToAmsterdam: 83,
  iowaToAmsterdam: 110,
};

const PHASE_SECONDS = Number(Bun.env.PHASE_SECONDS ?? 10);

/** A product page from Tokyo, with the shop's database in Virginia. */
export const DISTANCE = {
  products: 10_000,
  reviewsPerProduct: 20,
  pages: Number(Bun.env.PAGES ?? 200),
  /** Then the shopper writes and at once reads it back from the copy in Tokyo. */
  ownWrites: Number(Bun.env.PAGES ?? 200),
};

export const COMMIT = {
  seconds: PHASE_SECONDS,
  connections: [1, 32],
};

/** Orders stream into Virginia, and then Virginia is lost. */
export const LOST_REGION = {
  ordersPerSecond: 1000,
  connections: 32,
  seconds: PHASE_SECONDS,
  /** How long orders sent before the cut may still take to answer. */
  drainMs: 5000,
};

/** Shoppers in Virginia and Iowa buy the last units while the network splits them. */
export const SPLIT = {
  items: 100,
  unitsPerItem: 20,
  buysPerSecond: 50,
  connections: 8,
  beforeSeconds: 5,
  splitSeconds: Number(Bun.env.SPLIT_SECONDS ?? 30),
  /** A region that misses this many checks in a row counts as down. */
  checkEveryMs: 500,
  missesToFail: 6,
  checkTimeoutMs: 1000,
  leaseMs: 6000,
  renewEveryMs: 1000,
};
