import { Seats } from "../../src/seats";
import { EVENT, SEATS, SECTION, type Lab } from "../lab";

/** What the seats take on disk and on the way to the fan, and what it costs to read the map. */
export async function size(lab: Lab) {
  const seats = new Seats(lab.sql);
  const [row] = await lab.sql`
    SELECT count(*)::float8 AS rows, pg_table_size('seats')::float8 AS table, pg_indexes_size('seats')::float8 AS indexes FROM seats`;
  const letters = await seats.map(EVENT);
  const json = JSON.stringify(Array.from(letters, (letter, i) => ({ seat: i + 1, open: letter === "o" })));
  // Half of the seats taken at random is the hardest map to compress.
  const half = Array.from(letters, () => (Math.random() < 0.5 ? "o" : "x")).join("");
  return {
    rowBytes: Math.round(row.table / row.rows),
    indexBytesPerSeat: Math.round(row.indexes / row.rows),
    eventMb: Number((((row.table + row.indexes) / row.rows) * SEATS / 1e6).toFixed(1)),
    mapBytes: { json: json.length, letters: letters.length, lettersCompressed: Bun.gzipSync(half).length },
    wholeMapMs: await median(50, () => seats.map(EVENT)),
    seatsInASection: SECTION,
    sectionMs: await median(500, () => seats.sectionOf(EVENT, 1 + Math.floor(Math.random() * SEATS))),
  };
}

async function median(times: number, work: () => Promise<unknown>): Promise<number> {
  const took: number[] = [];
  for (let i = 0; i < times; i++) {
    const from = performance.now();
    await work();
    took.push(performance.now() - from);
  }
  return Number(took.sort((a, b) => a - b)[times >> 1]!.toFixed(2));
}
