import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { placeOrder } from "../../src/shop";
import type { Copy, Lab } from "../lab";
import { LOST_REGION } from "../settings";
import { nextOrder, summary, within } from "../timing";

const CASES: { copy: Copy; waits: boolean }[] = [
  { copy: "iowa", waits: false },
  { copy: "iowa", waits: true },
  { copy: "tokyo", waits: false },
];

/**
 * Orders stream into Virginia, and then Virginia is gone: the link to the copy
 * goes dark mid-stream and the app stops with it. The copy takes over. An order
 * Virginia confirmed before it went and the copy never got is lost.
 *
 * A confirmed order is one Virginia committed before the cut and answered. The
 * order's own time in the database says which side of the cut it fell on, since
 * the bench reads its answers later than Virginia sends them.
 */
export async function lostRegion(lab: Lab) {
  const cases = [];
  for (const { copy, waits } of CASES) {
    await lab.waitFor(waits ? copy : "");
    const sql = new SQL(lab.virginiaUrl("virginia"), { max: LOST_REGION.connections });
    const answered = new Set<number>();
    const pending: Promise<void>[] = [];
    const latency = new Histogram();
    const start = performance.now();
    const end = start + LOST_REGION.seconds * 1000;
    for (let sent = 0; ; sent++) {
      const due = start + (sent * 1000) / LOST_REGION.ordersPerSecond;
      if (due >= end) break;
      if (due > performance.now()) await Bun.sleep(due - performance.now());
      const id = nextOrder();
      const placed = performance.now();
      pending.push(
        placeOrder(sql, id, 1, "virginia").then(
          () => {
            answered.add(id);
            latency.add(performance.now() - placed);
          },
          () => {},
        ),
      );
    }
    const goneAt = new Date();
    await lab.cut(`${copy}ToVirginia`);
    // Orders that wait for a copy past the cut never get an answer.
    await within(Promise.all(pending), LOST_REGION.drainMs);
    const before = await lab.sql`SELECT id FROM orders WHERE region = 'virginia' AND at < ${goneAt}`;
    const confirmed = before
      .map((row: { id: string | number }) => Number(row.id))
      .filter((id: number) => answered.has(id));
    const promoteMs = await lab.promote(copy);
    const survivor = new SQL(lab.copyUrl(copy), { max: 1 });
    const kept = await survivor`SELECT id FROM orders WHERE region = 'virginia'`;
    await survivor.close();
    const there = new Set(kept.map((row: { id: string | number }) => Number(row.id)));
    const lost = confirmed.filter((id: number) => !there.has(id));
    cases.push({
      copy,
      waitsForCopy: waits,
      sent: pending.length,
      confirmed: confirmed.length,
      lost: lost.length,
      lostMs: Math.round((lost.length * 1000) / LOST_REGION.ordersPerSecond),
      promoteMs: Math.round(promoteMs),
      commitMs: summary(latency),
    });
    await sql.close({ timeout: 0 });
    await lab.fresh();
  }
  return { ordersPerSecond: LOST_REGION.ordersPerSecond, seconds: LOST_REGION.seconds, cases };
}
