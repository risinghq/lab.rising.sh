import { seeded } from "@lab/bench-kit/random";
import { Chunk } from "../../src/gorilla";
import type { Lab } from "../lab";
import { POINTS_PER_SERIES, SERIES_COUNTS } from "../settings";
import { round } from "./volume";

const COUNTRIES = 100;
const PAGES = 50;
const CUSTOMERS = 2_000_000;

/**
 * The memory one series costs in a store that keeps each series' open block in memory, found by
 * filling the store with this many series of real processor readings.
 */
export async function labels(lab: Lab) {
  const cpu = (await lab.machines()).find((s) => s.metric === "cpu")!.values;
  const counts: Record<string, object> = {};
  for (const count of SERIES_COUNTS) {
    const random = seeded(count);
    const before = used();
    const store = new Map<string, Chunk>();
    while (store.size < count) {
      const country = Math.floor(random() * COUNTRIES);
      const page = Math.floor(random() * PAGES);
      const customer = Math.floor(random() * CUSTOMERS);
      const name = `requests{country="c${country}",page="/page/${page}",customer="${customer}"}`;
      if (store.has(name)) continue;
      const chunk = new Chunk();
      for (let i = 0; i < POINTS_PER_SERIES; i++) chunk.append(1_700_000_000 + i * 15, cpu[i % cpu.length]!);
      store.set(name, chunk);
    }
    const after = used();
    let packed = 0;
    for (const chunk of store.values()) packed += chunk.bytes;
    counts[count] = {
      bytesPerSeries: round((after - before) / count),
      packedBytesPerSeries: round(packed / count),
    };
    store.clear();
  }
  return {
    pointsPerSeries: POINTS_PER_SERIES,
    withoutCustomer: COUNTRIES * PAGES,
    withCustomer: COUNTRIES * PAGES * CUSTOMERS,
    counts,
  };
}

/** Bytes this process holds after a full collection. */
function used(): number {
  Bun.gc(true);
  const { heapUsed, external } = process.memoryUsage();
  return heapUsed + external;
}
