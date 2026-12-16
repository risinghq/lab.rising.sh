/** Three monthly crawls of Common Crawl, oldest first. */
export const CRAWLS = [
  "CC-MAIN-2026-39",
  "CC-MAIN-2026-43",
  "CC-MAIN-2026-47",
] as const;
/** The newest crawl, where the counts of sites and pages come from. */
export const NEWEST = CRAWLS[2];
/**
 * The slice of each index that is read: the sites whose reversed names sort between these
 * keys, about a quarter of a percent of the index.
 */
export const FROM = Bun.env.FROM ?? "com,kristenelizabethdesign)";
export const TO = Bun.env.TO ?? "com,laliga)~";

/** The question's target: a billion pages in thirty days. */
export const PAGES = 1e9;
export const PAGES_PER_SECOND = PAGES / (30 * 86_400);
/** Bits of a Bloom filter for each address it holds. */
export const BITS_PER_KEY = 10;
/** The addresses a full-size filter and fingerprint table are sized for. */
export const KEYS = Number(Bun.env.KEYS ?? 1e9);
/** Fingerprints loaded into Postgres before the lookups. */
export const ROWS = Number(Bun.env.ROWS ?? 1e8);
/** Links a crawler asks the database about in one statement. */
export const BATCH = 40;
export const SECONDS = Number(Bun.env.SECONDS ?? 20);

/** The made-up web the crawl run fetches from. */
export const WEB = {
  sites: 20_000,
  pagesPerSite: 1_000,
  linksPerPage: 40,
  sameSiteShare: 0.6,
  /** Every page answers after this long, a stand-in for a slow site far away. */
  delayMs: 2_000,
  fillerBytes: 20_000,
} as const;
/** The crawler's rules for each site. */
export const LIMITS = { pauseMs: 1_000, pagesPerSite: 500, depth: 16 };
export const IN_FLIGHT = (Bun.env.IN_FLIGHT ?? "100,400,1600,6400")
  .split(",")
  .map(Number);
export const WARM_SECONDS = Number(Bun.env.WARM_SECONDS ?? 10);
export const CRAWL_SECONDS = Number(Bun.env.CRAWL_SECONDS ?? 30);
