/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const { ingest, readers, tell } = results.sittings[0]!;
const count = (value: number) => value.toLocaleString("en");

const STORES = {
  oneRow: "one row, last arrival wins",
  everyScan: "every scan as it arrives",
  everyScanOnce: "each scan once, newest wins",
  withAnswer: "each scan once, page kept ready",
} as const;

const wrong = barChart({
  title: "Only the newest scan may set the state",
  subtitle: `The most parcels showing an old state at any of ${ingest.methods.oneRow.wrong.length} checks, by how scans are kept`,
  description:
    "A scan that arrives late overwrites a newer one when the last arrival wins. Keyed by scan id, with the parcel row changed only by a newer scan, no parcel goes back.",
  bars: Object.entries(STORES).map(([method, label]) => {
    const most = Math.max(...ingest.methods[method as keyof typeof STORES].wrong);
    return { label, value: most, said: `${count(most)} parcels` };
  }),
});

const second = readers.passes.filter(({ pass }) => pass === 2);
const PATHS = { history: "read every scan", answer: "read the ready row" } as const;
const reads = barChart({
  title: "A page kept ready is one row to read",
  subtitle: `Slowest 1 in 100 page loads at ${count(results.reads.perSecond)} a second, among ${count(readers.parcels)} parcels, second pass`,
  description:
    "Every scan of a parcel sits on its own page of the table, so the history is several reads from disk or memory. The ready row is one.",
  bars: second.map(({ path, result }) => ({
    label: PATHS[path as keyof typeof PATHS],
    value: result.latencyMs.p99,
    said: `${result.latencyMs.p99} ms`,
  })),
});

const MODES = { inline: "send during the scan", outbox: "write to an outbox" } as const;
const told = barChart({
  title: "An outbox loses no message when the sender fails",
  subtitle: `Delivered parcels whose customer never heard, after the message service failed for ${results.tell.outage.seconds} s`,
  description:
    "Sent during the scan, every message that fails is gone. Written to an outbox in the same transaction as the scan, it waits until the service is back.",
  bars: Object.entries(MODES).map(([mode, label]) => {
    const run = tell[mode as keyof typeof MODES];
    return { label, value: run.lost, said: `${count(run.lost)} parcels` };
  }),
});

await Bun.write(new URL("../charts/wrong.svg", import.meta.url), wrong);
await Bun.write(new URL("../charts/reads.svg", import.meta.url), reads);
await Bun.write(new URL("../charts/tell.svg", import.meta.url), told);
