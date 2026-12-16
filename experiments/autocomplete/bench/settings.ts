/** The day whose page views stand in for a day of searches, and the hours read from it. */
export const DAY = "2026-12-01";
export const HOURS = Number(Bun.env.HOURS ?? 24);
/** The hour that plays "now", read after the day. */
export const NOW = "2026-12-02T14";
/** A search is suggested only when it was looked for this often in the day. */
export const LEAST_SEEN = 10;
export const SECONDS = Number(Bun.env.SECONDS ?? 10);
