/** Sizes that a trial on a small machine can turn down. */
export const PLAYERS = Number(Bun.env.PLAYERS ?? 25_000_000);
export const SECONDS = Number(Bun.env.SECONDS ?? 15);
/** A season of 90 days. */
export const SEASON_SECONDS = 90 * 24 * 3600;
/** Points of a typical player. Few reach many times this. */
export const MEAN_POINTS = 1200;
