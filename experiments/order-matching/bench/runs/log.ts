import { streamOf } from "../../src/stream";
import { runPrimary } from "../durable/primary";
import { spawnFollower } from "../durable/spawn";
import type { Lab } from "../lab";
import { ARRIVAL_SECONDS, ARRIVALS_PER_SECOND, BATCH_ORDERS, FLUSH_EACH_ORDERS } from "../settings";

const PORT = 15600;

/**
 * The engine writes each order to a journal before it confirms it: with a
 * flush per order, with orders flushed together, and with a copy on another
 * process that must hold the order too. Each is run as fast as it goes, and
 * then with orders arriving at a steady rate, to see how long a sender waits.
 */
export async function log(lab: Lab) {
  const stream = streamOf(lab.stocks[0]!.stream);
  const steady = Math.min(stream.count, ARRIVALS_PER_SECOND * ARRIVAL_SECONDS);
  const ways = [
    { way: "flush each", batch: 1, copy: false, events: Math.min(stream.count, FLUSH_EACH_ORDERS) },
    { way: "flush together", batch: BATCH_ORDERS, copy: false, events: steady },
    { way: "flush together, with a copy", batch: BATCH_ORDERS, copy: true, events: steady },
  ];
  const rows = [];
  for (const { way, batch, copy, events } of ways) {
    const fastest = await once(lab, stream, events, Infinity, batch, copy);
    const steadyRun = fastest.ordersPerSecond > ARRIVALS_PER_SECOND ? await once(lab, stream, events, ARRIVALS_PER_SECOND, batch, copy) : undefined;
    rows.push({ way, events, ordersPerSecond: fastest.ordersPerSecond, confirmMs: steadyRun?.confirmMs });
  }
  return { symbol: stream.symbol, perSecond: ARRIVALS_PER_SECOND, rows };
}

async function once(lab: Lab, stream: ReturnType<typeof streamOf>, events: number, perSecond: number, batch: number, copy: boolean) {
  const follower = copy ? await spawnFollower(lab.cpus.postgres, PORT, `${lab.directory}/copy.journal`, events, stream.ids, false) : undefined;
  try {
    return await runPrimary({ stream, events, perSecond, batch, journal: `${lab.directory}/primary.journal`, follower: copy ? PORT : undefined });
  } finally {
    follower?.child.kill();
    await follower?.child.exited;
  }
}
