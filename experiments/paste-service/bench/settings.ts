/** Sizes that a trial on a small machine can turn down. */
export const PASTES = Number(Bun.env.PASTES ?? 2_000_000);
export const SECONDS = Number(Bun.env.SECONDS ?? 15);
export const MEAN_BYTES = 10_240;
export const MAX_BYTES = 512 * 1024;
export const OWNERS = 100_000;
/** The question gives no mix of lifetimes, so this one is ours: half never end. */
export const LIFETIMES: [seconds: number | null, share: number][] = [
  [null, 0.5],
  [365 * 86_400, 0.1],
  [30 * 86_400, 0.1],
  [7 * 86_400, 0.1],
  [86_400, 0.1],
  [3_600, 0.1],
];
/** Pastes arrive evenly over the last day. */
export const DAY_SECONDS = 86_400;
