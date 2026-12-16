/** A season of up to 97 days fits in 23 bits of seconds. */
export const SECOND_BITS = 23;
const SECONDS = 2 ** SECOND_BITS;
/** A double counts every whole number up to 2^53 exactly, so 30 bits are left for points. */
export const MAX_POINTS = 2 ** (53 - SECOND_BITS) - 1;

/**
 * Points and the season time left when they were reached, as one number.
 * More points rank higher. Equal points rank by who got there first, who had more time left.
 */
export function packed(points: number, secondsLeft: number): number {
  if (!Number.isInteger(points) || points < 0 || points > MAX_POINTS)
    throw new RangeError(`Points must be a whole number from 0 to ${MAX_POINTS}`);
  if (!Number.isInteger(secondsLeft) || secondsLeft < 0 || secondsLeft >= SECONDS)
    throw new RangeError(`Seconds left must be a whole number below ${SECONDS}`);
  return points * SECONDS + secondsLeft;
}

export function unpacked(score: number): { points: number; secondsLeft: number } {
  return { points: Math.floor(score / SECONDS), secondsLeft: score % SECONDS };
}
