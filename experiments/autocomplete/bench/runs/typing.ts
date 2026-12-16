import { seeded } from "@lab/bench-kit/random";
import { keyGaps, requestsSent } from "../../src/typing";
import { LONGEST_STORED } from "../../src/suggest";
import type { Lab } from "../lab";
import { askedPrefixes, typedSample } from "../sample";

/** Mean pauses between keys, in milliseconds: a fast, a usual and a slow typist. */
const TYPISTS = [120, 240, 360];
/** How long the box waits after a key before it asks. */
const WAITS = [0, 100, 200, 300];
/** How many of the most asked beginnings one server keeps in its own memory. */
const CACHED = [1_000, 10_000, 100_000];

/** How many letters people type before their search shows, and the requests that sends. */
export async function typing(lab: Lab) {
  const sample = await typedSample(lab);
  const mean = (pick: (t: (typeof sample)[number]) => number) =>
    Number((sample.reduce((sum, t) => sum + pick(t), 0) / sample.length).toFixed(2));
  const letters = {
    searches: sample.length,
    meanLength: mean((t) => t.length),
    meanLettersTyped: mean((t) => t.letters),
    shownByLetter: [1, 2, 3, 4, 5, 6, 8, 10].map((l) => ({
      letter: l,
      share: Number((sample.filter((t) => t.letters <= l).length / sample.length).toFixed(3)),
    })),
    longerThanStored: Number((sample.filter((t) => t.length > LONGEST_STORED).length / sample.length).toFixed(3)),
  };
  const requests = TYPISTS.map((typistMs) => ({
    typistMs,
    perSearch: Object.fromEntries(
      WAITS.map((wait) => {
        const random = seeded(typistMs);
        let sent = 0;
        for (const t of sample) sent += requestsSent(keyGaps(random, t.letters, typistMs), wait);
        return [`wait ${wait} ms`, Number((sent / sample.length).toFixed(2))];
      }),
    ),
  }));
  return { letters, requests, cache: cacheHits(sample) };
}

/** The share of asks a server answers from memory when it keeps only the busiest beginnings. */
function cacheHits(sample: Awaited<ReturnType<typeof typedSample>>) {
  const asked = new Map<string, number>();
  let total = 0;
  for (const prefix of askedPrefixes(sample)) {
    asked.set(prefix, (asked.get(prefix) ?? 0) + 1);
    total++;
  }
  const counts = [...asked.values()].sort((a, b) => b - a);
  return {
    asks: total,
    distinctBeginnings: counts.length,
    hitShare: Object.fromEntries(
      CACHED.map((kept) => {
        const hits = counts.slice(0, kept).reduce((a, b) => a + b, 0);
        return [String(kept), Number((hits / total).toFixed(3))];
      }),
    ),
  };
}
