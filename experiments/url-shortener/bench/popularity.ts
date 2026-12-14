/** The sum 1 + 1/2 + … + 1/n. */
const harmonic = (n: number) => Math.log(n) + 0.5772156649 + 1 / (2 * n);

/**
 * Picks links so that the one at rank r gets opens in proportion to 1/r, the
 * usual shape of popularity on the web (Zipf's law). Ranks start at 0.
 */
export function zipf(links: number, random: () => number): () => number {
  const cumulative = new Float64Array(links);
  let total = 0;
  for (let rank = 0; rank < links; rank++) cumulative[rank] = total += 1 / (rank + 1);
  return () => {
    const target = random() * total;
    let [low, high] = [0, links - 1];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (cumulative[middle]! < target) low = middle + 1;
      else high = middle;
    }
    return low;
  };
}

/**
 * The share of opens a cache answers when an entry lives for a fixed time
 * after the miss that stored it, and how many entries it holds. A link opened
 * k times per lifetime misses once and then hits k times.
 */
export function hitRate(links: number, opensPerSecond: number, ttlSeconds: number) {
  const opensPerTtl = (opensPerSecond * ttlSeconds) / harmonic(links);
  let [hits, entries] = [0, 0];
  let rank = 1;
  while (rank <= links) {
    // Ranks far down the list are so alike that one stands for a range.
    const width = Math.min(links - rank + 1, Math.max(1, Math.floor(rank / 1000)));
    const k = opensPerTtl / (rank + (width - 1) / 2);
    const cached = k / (1 + k);
    hits += width * (k / opensPerTtl / harmonic(links)) * cached;
    entries += width * cached;
    rank += width;
  }
  return { hitRate: hits, entries: Math.round(entries) };
}

/** A repeatable source of random numbers from 0 to 1 (mulberry32). */
export function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
