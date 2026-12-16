/**
 * How many requests one typed search sends when the box waits `waitMs` after the
 * last key before it asks. `gapsMs` are the pauses between keys, one fewer than the
 * letters. Every pause longer than the wait sends a request, and the last key always
 * sends one.
 */
export function requestsSent(gapsMs: number[], waitMs: number): number {
  return 1 + gapsMs.filter((gap) => gap > waitMs).length;
}

/** Pauses between keys, spread like real typing: most near the mean, a few long. */
export function keyGaps(random: () => number, letters: number, meanMs: number, spread = 0.5): number[] {
  const mu = Math.log(meanMs) - (spread * spread) / 2;
  return Array.from({ length: Math.max(0, letters - 1) }, () => Math.exp(mu + spread * normal(random)));
}

function normal(random: () => number): number {
  return Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random());
}
