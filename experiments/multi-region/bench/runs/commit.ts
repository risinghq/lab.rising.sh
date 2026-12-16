import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { placeOrder } from "../../src/shop";
import type { Lab } from "../lab";
import { COMMIT } from "../settings";
import { nextOrder, summary } from "../timing";

/** Which copies a commit in Virginia waits for, as `synchronous_standby_names` says it. */
const WAITS = [
  { waitsFor: "no copy", standbys: "" },
  { waitsFor: "Iowa", standbys: "iowa" },
  { waitsFor: "Tokyo", standbys: "tokyo" },
  { waitsFor: "the nearer of the two", standbys: "ANY 1 (iowa, tokyo)" },
  { waitsFor: "both copies", standbys: "ANY 2 (iowa, tokyo)" },
];

/** An app in Virginia places orders as fast as it can, while Virginia waits for each copy in turn. */
export async function commit(lab: Lab) {
  const cases = [];
  for (const { waitsFor, standbys } of WAITS) {
    await lab.waitFor(standbys);
    for (const connections of COMMIT.connections) {
      const sql = new SQL(lab.virginiaUrl("virginia"), { max: connections });
      try {
        const latency = new Histogram();
        const end = performance.now() + COMMIT.seconds * 1000;
        const worker = async () => {
          while (performance.now() < end) {
            const started = performance.now();
            await placeOrder(sql, nextOrder(), 1, "virginia");
            latency.add(performance.now() - started);
          }
        };
        await Promise.all(Array.from({ length: connections }, worker));
        cases.push({
          waitsFor,
          standbys,
          connections,
          perSecond: Math.round(latency.count / COMMIT.seconds),
          ms: summary(latency),
        });
      } finally {
        await sql.close();
      }
    }
  }
  await lab.waitFor("");
  return { seconds: COMMIT.seconds, cases };
}
