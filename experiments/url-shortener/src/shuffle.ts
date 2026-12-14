import { createHmac } from "node:crypto";
import { CODE_SPACE } from "./base62";

const HALF_BITS = 21n;
const HALF_MASK = (1n << HALF_BITS) - 1n;
const ROUNDS = 4;

/**
 * A keyed one-to-one map of the numbers below CODE_SPACE onto themselves.
 *
 * A Feistel network shuffles 42-bit numbers, and 2^42 is a little more than
 * CODE_SPACE. A result outside the space is shuffled again until it lands
 * inside. That keeps the map one-to-one.
 */
export function shuffler(key: string): (value: bigint) => bigint {
  const scramble = (round: number, half: bigint) => {
    const digest = createHmac("sha256", key).update(`${round}:${half}`).digest();
    return BigInt(digest.readUInt32BE(0)) & HALF_MASK;
  };
  const permute = (value: bigint) => {
    let left = value >> HALF_BITS;
    let right = value & HALF_MASK;
    for (let round = 0; round < ROUNDS; round++) {
      [left, right] = [right, left ^ scramble(round, right)];
    }
    return (left << HALF_BITS) | right;
  };
  return (value) => {
    let shuffled = permute(value);
    while (shuffled >= CODE_SPACE) shuffled = permute(shuffled);
    return shuffled;
  };
}
