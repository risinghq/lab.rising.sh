import { SQL } from "bun";
import { Histogram } from "@lab/bench-kit/histogram";
import { sendGuests } from "../guests";
import type { Lab } from "../lab";
import { SEARCH } from "../settings";

const PHASES = [
  { phase: "bookings only", searches: false, onCopy: false },
  { phase: "searches on the primary", searches: true, onCopy: false },
  { phase: "searches on the copy", searches: true, onCopy: true },
];

/** Bookings arrive at a fixed rate while guests search, on the primary and then on its copy. */
export async function search(lab: Lab) {
  const copy = new SQL(lab.copyUrl, { max: 1 });
  try {
    const results = [];
    for (const { phase, searches, onCopy } of PHASES) {
      const lag = new Histogram();
      const sampler = setInterval(async () => {
        const [{ ms }] = await copy`
          SELECT coalesce(extract(epoch FROM now() - pg_last_xact_replay_timestamp()) * 1000, 0)::float8 AS ms`;
        lag.add(Math.max(0, ms));
      }, SEARCH.lagEveryMs);
      const sent = await sendGuests(lab, [
        {
          role: "book",
          perSecond: SEARCH.bookingsPerSecond,
          connections: SEARCH.bookingConnections,
          seconds: SEARCH.seconds,
        },
        ...(searches
          ? [{ role: "search" as const, connections: SEARCH.searchConnections, seconds: SEARCH.seconds, searchOnCopy: onCopy }]
          : []),
      ]);
      clearInterval(sampler);
      const [bookings, searchers] = sent.groups;
      results.push({
        phase,
        primaryCores: sent.primaryCores,
        copyCores: sent.copyCores,
        bookings: { ...bookings!, perSecond: Math.round((bookings!.booked + bookings!.full) / SEARCH.seconds) },
        searches: searchers ? { ...searchers, perSecond: Math.round(searchers.searches / SEARCH.seconds) } : null,
        copyLagMs: { p50: lag.at(0.5), p99: lag.at(0.99), longest: lag.at(1) },
      });
    }
    return results;
  } finally {
    await copy.close();
  }
}
