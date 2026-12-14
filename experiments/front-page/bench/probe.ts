import { Load } from "@lab/bench-kit/load";
import type { Servers } from "@lab/bench-kit/servers";
import {
  cpuTimeUs,
  family,
  kernelBytes,
  memoryBytes,
} from "@lab/bench-kit/usage";
import { signToken } from "../src/token";
import type { Design, Lab } from "./lab";
import { POSTS } from "./seed-posts";
import { PORT, SECRET } from "./server-address";
import { type Newest, peopleOnline } from "./traffic";

const LOADER = new URL("./loader.ts", import.meta.url);

export interface ProbeOptions {
  perSecond: number;
  connections?: number;
  warmSeconds?: number;
  seconds?: number;
  /** Publish a new post this often, in seconds. */
  publishEvery?: number;
}

export interface ProbeResult {
  perSecond: number;
  peopleOnline: number;
  passed: boolean;
  statuses: Record<string, number>;
  latencyMs: { p50: number; p95: number; p99: number; max: number };
  /** How late the load itself ran. A large value means that the load was the limit. */
  loadLagP99Ms: number;
  /** CPU time for one request, in microseconds. */
  cpuUs: { app: number; postgres: number };
  coresUsed: { app: number; postgres: number };
  memoryMb: { app: number; perConnectionKb: { app: number; kernel: number } };
  published?: number[];
}

/** Sends one steady load to a fresh server and reports what it did. */
export async function probe(
  lab: Lab,
  design: Design,
  options: ProbeOptions,
): Promise<ProbeResult> {
  const {
    perSecond,
    connections = 4000,
    warmSeconds = 3,
    seconds = 10,
    publishEvery = null,
  } = options;
  const app = await lab.start(design);
  const before = { app: memoryBytes(app.pids), kernel: kernelBytes() };
  let load: Load | undefined;
  try {
    load = await Load.open<Newest>({
      loader: LOADER,
      cpus: lab.cpus.load,
      port: PORT,
      connections,
      perSecond,
      warmSeconds,
      seconds,
      traffic: { post: POSTS, publishEvery },
    });
    const opened = { app: memoryBytes(app.pids), kernel: kernelBytes() };
    const { startAt, result } = load.run();
    const published = publishEvery
      ? publishing(startAt, publishEvery, warmSeconds + seconds)
      : undefined;

    const used = await cpuUsed(lab, app, startAt + warmSeconds * 1000, seconds);
    const { statuses, latency, lag } = await result;
    const requests = perSecond * seconds;
    const latencyMs = {
      p50: latency.at(0.5),
      p95: latency.at(0.95),
      p99: latency.at(0.99),
      max: latency.at(1),
    };
    const ok = (statuses[200] ?? 0) + (statuses[204] ?? 0);
    const perConnectionKb = (from: number, to: number) =>
      Number(((to - from) / connections / 1024).toFixed(1));
    return {
      perSecond,
      peopleOnline: peopleOnline(perSecond),
      passed:
        latencyMs.p95 < 500 &&
        latencyMs.p99 < 1000 &&
        ok > 0.99 * latency.count,
      statuses,
      latencyMs,
      loadLagP99Ms: lag.at(0.99),
      cpuUs: {
        app: Math.round(used.app / requests),
        postgres: Math.round(used.postgres / requests),
      },
      coresUsed: {
        app: cores(used.app, seconds),
        postgres: cores(used.postgres, seconds),
      },
      memoryMb: {
        app: Math.round(memoryBytes(app.pids) / 2 ** 20),
        perConnectionKb: {
          app: perConnectionKb(before.app, opened.app),
          // The kernel holds a socket at each end, and only one is the server's.
          kernel: perConnectionKb(before.kernel, opened.kernel) / 2,
        },
      },
      ...(published && { published: await published }),
    };
  } finally {
    await load?.close();
    await app.stop();
  }
}

const cores = (us: number, seconds: number) =>
  Number((us / 1e6 / seconds).toFixed(2));

/** CPU time each side spends between two moments, in microseconds. */
async function cpuUsed(lab: Lab, app: Servers, from: number, seconds: number) {
  const read = () => ({
    app: cpuTimeUs(app.pids),
    postgres: cpuTimeUs(family(lab.postgres.server.pid)),
  });
  await Bun.sleep(from - Date.now());
  const start = read();
  await Bun.sleep(from + seconds * 1000 - Date.now());
  const end = read();
  return { app: end.app - start.app, postgres: end.postgres - start.postgres };
}

/** Publishes posts on time, and returns the status of each. */
async function publishing(
  startAt: number,
  every: number,
  seconds: number,
): Promise<number[]> {
  const statuses: number[] = [];
  for (let at = every; at < seconds; at += every) {
    await Bun.sleep(startAt + at * 1000 - Date.now());
    const answer = await fetch(`http://127.0.0.1:${PORT}/posts`, {
      method: "POST",
      headers: { authorization: `Bearer ${signToken(1, SECRET)}` },
      body: JSON.stringify({
        title: "Breaking news",
        summary: "It just happened.",
        body: "More soon. ".repeat(180),
      }),
    });
    statuses.push(answer.status);
  }
  return statuses;
}
