import { Histogram } from "@lab/bench-kit/histogram";
import { Load } from "@lab/bench-kit/load";
import type { Servers } from "@lab/bench-kit/servers";
import type { Lab } from "../lab";
import type { Traffic } from "../loader";
import { APP_PORT, PUSH_PORT } from "../ports";
import { TELL } from "../settings";

const LOADER = new URL("../loader.ts", import.meta.url);
const PUSH = `http://127.0.0.1:${PUSH_PORT}`;
const DRAIN_SECONDS = 60;
const MODES = ["inline", "outbox"] as const;

/**
 * Delivery scans arrive at a steady pace, and each must end in one message to the
 * customer. Partway through, the message service fails for some seconds. The scan
 * service either sends the message during the request, or writes it to an outbox in the
 * same transaction as the scan and leaves the sending to a relay.
 */
export async function tell(lab: Lab) {
  const modes: Partial<Record<(typeof MODES)[number], Awaited<ReturnType<typeof once>>>> = {};
  for (const mode of MODES) {
    console.log(`  ${mode}`);
    modes[mode] = await once(lab, mode);
  }
  return modes;
}

async function once(lab: Lab, mode: (typeof MODES)[number]) {
  await lab.sql`TRUNCATE scans, outbox`;
  const running: Servers[] = [];
  let load: Load | undefined;
  try {
    running.push(await lab.push());
    running.push(await lab.server(mode));
    if (mode === "outbox") running.push(await lab.relay());
    load = await Load.open<Traffic>({
      loader: LOADER,
      cpus: lab.cpus.load,
      port: APP_PORT,
      connections: TELL.connections,
      perSecond: TELL.perSecond,
      warmSeconds: TELL.warmSeconds,
      seconds: TELL.seconds,
      traffic: { kind: "scan" },
    });
    const { startAt, result } = load.run();
    const from = startAt + (TELL.warmSeconds + TELL.outage.fromSecond) * 1000;
    await post("/outage", { from, to: from + TELL.outage.seconds * 1000 });
    const { statuses, latency } = await result;
    const drainSeconds = await drained(lab);
    const report = (await (await fetch(`${PUSH}/report`)).json()) as {
      pushes: number;
      parcels: number;
      delay: number[];
    };
    const delay = new Histogram(report.delay);
    const [{ stored }] = await lab.sql`SELECT count(*)::int AS stored FROM scans`;
    return {
      statuses,
      scanMs: { p50: latency.at(0.5), p99: latency.at(0.99) },
      stored,
      /** Stored scans whose customer never heard. */
      lost: stored - report.parcels,
      /** Messages a customer got more than once. */
      duplicates: report.pushes - report.parcels,
      drainSeconds,
      pushDelayMs: { p50: delay.at(0.5), p99: delay.at(0.99), max: delay.at(1) },
    };
  } finally {
    await load?.close();
    for (const one of running.reverse()) await one.stop();
  }
}

/** Seconds after the load ends until the outbox is empty, or null when it never empties. */
async function drained(lab: Lab): Promise<number | null> {
  const start = Date.now();
  while (Date.now() - start < DRAIN_SECONDS * 1000) {
    const [{ left }] = await lab.sql`SELECT count(*)::int AS left FROM outbox`;
    if (!left) return Number(((Date.now() - start) / 1000).toFixed(1));
    await Bun.sleep(100);
  }
  return null;
}

async function post(path: string, body: unknown): Promise<void> {
  const answer = await fetch(`${PUSH}${path}`, { method: "POST", body: JSON.stringify(body) });
  if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
}
