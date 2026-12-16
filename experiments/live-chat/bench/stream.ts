import { Histogram } from "@lab/bench-kit/histogram";
import { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, memoryBytes, tcpBufferBytes } from "@lab/bench-kit/usage";
import { COUNTS, type Change } from "../src/protocol";
import type { RoomOptions } from "../src/room";
import type { ServerSettings } from "../src/server";
import { Crew } from "./crew";
import type { Lab } from "./lab";
import type { Audience, Order, Result } from "./viewers";

const PORT = 18190;
const ADDRESSES = 8;
const WARM_SECONDS = 3;
const TEXT = "lorem ipsum dolor sit amet ".repeat(3).slice(0, 72);
const MB = 2 ** 20;

export interface Stream {
  /** Lines that people write each second. One more change each second removes a line. */
  perSecond: number;
  seconds: number;
}

/**
 * Starts servers and viewers afresh, lets the chat run, and measures it once the
 * first seconds are over.
 */
export async function watch(lab: Lab, room: RoomOptions, audience: Audience, stream: Stream) {
  const servers = await Servers.start({
    main: new URL("../src/server.ts", import.meta.url),
    processes: lab.cpus.app.length,
    cpus: lab.cpus.app,
    settings: { ...room, redis: lab.redis.url, port: PORT } satisfies ServerSettings,
  });
  const viewers = await Crew.start<Order, Result | null>(
    new URL("viewers.ts", import.meta.url),
    lab.cpus.load.length,
    lab.cpus.load,
    { servers: Array.from({ length: ADDRESSES }, (_, i) => `127.0.0.${i + 1}:${PORT}`) },
  );
  try {
    await viewers.ask({ connect: audience });
    await lab.redis.client.del(COUNTS);
    const writing = write(stream);
    await Bun.sleep(WARM_SECONDS * 1000);
    const from = now();
    await viewers.ask({ measure: from });
    const before = await usage(lab, servers, viewers);
    await Bun.sleep((stream.seconds - WARM_SECONDS) * 1000);
    const to = now();
    await viewers.ask({ hold: to });
    const after = await usage(lab, servers, viewers);
    const removals = (await writing).filter((at) => from <= at && at < to).length;
    // Lines written just before the window closed are still on their way.
    await Bun.sleep(1000);
    const parts = (await viewers.ask("result")) as Result[];
    return said(parts, before, after, (to - from) / 1000, audience, removals);
  } finally {
    await viewers.ask("disconnect").catch(() => {});
    await viewers.stop();
    await servers.stop();
  }
}

/**
 * Writes lines at an even pace. Once a second it removes a line from a second before.
 * It returns when each removal was sent.
 */
async function write({ perSecond, seconds }: Stream): Promise<number[]> {
  const url = `http://127.0.0.1:${PORT}/changes`;
  const post = (change: Change) =>
    void fetch(url, { method: "POST", body: JSON.stringify(change) }).then(
      (response) => void (response.ok || failed.push(`HTTP ${response.status}`)),
      (error: Error) => void failed.push(error.message),
    );
  const failed: string[] = [];
  const began = now();
  const removals: number[] = [];
  for (let id = 1; id <= perSecond * seconds; id++) {
    const at = began + ((id - 1) / perSecond) * 1000;
    while (now() < at) await Bun.sleep(1);
    post({ line: { id, at, text: TEXT } });
    if (id % perSecond === 0 && id > perSecond) {
      post({ removed: { id: id - perSecond, at } });
      removals.push(at);
    }
  }
  if (failed.length) console.error(`${failed.length} writes failed, as ${failed[0]}`);
  return removals;
}

const now = () => performance.timeOrigin + performance.now();

async function usage(lab: Lab, servers: Servers, viewers: Crew<Order, Result | null>) {
  const counts = await lab.redis.client.hgetall(COUNTS);
  return {
    servers: cpuTimeUs(servers.pids),
    redis: cpuTimeUs([lab.redis.pid]),
    viewers: cpuTimeUs(viewers.pids),
    memory: memoryBytes(servers.pids),
    tcp: tcpBufferBytes(),
    skipped: Number(counts.skipped ?? 0),
    closed: Number(counts.closed ?? 0),
  };
}

type Usage = Awaited<ReturnType<typeof usage>>;

function said(
  parts: Result[],
  before: Usage,
  after: Usage,
  seconds: number,
  { viewers, slow }: Audience,
  removalsSent: number,
) {
  const sum = (name: keyof Result) => parts.reduce((all, part) => all + Number(part[name]), 0);
  const lag = new Histogram();
  for (const part of parts) lag.merge(new Histogram(part.lag));
  const cores = (name: "servers" | "redis" | "viewers") =>
    rounded((after[name] - before[name]) / (seconds * 1e6));
  const readers = sum("readers");
  return {
    cores: { servers: cores("servers"), redis: cores("redis"), viewers: cores("viewers") },
    perViewerEachSecond: {
      frames: rounded(sum("frames") / viewers / seconds),
      kb: rounded(sum("bytes") / 1024 / viewers / seconds),
      lines: rounded(sum("lines") / readers / seconds),
    },
    lagMs: lag.count
      ? { p50: rounded(lag.at(0.5)), p99: rounded(lag.at(0.99)), longest: rounded(lag.at(1)) }
      : null,
    removals: { sent: removalsSent, seenEach: rounded(sum("removed") / readers) },
    closed: sum("closed"),
    ...(slow
      ? {
          serverClosed: after.closed,
          skippedEachSecond: rounded((after.skipped - before.skipped) / seconds),
          serverMb: Math.round(after.memory / MB),
          serverGrowthMb: Math.round((after.memory - before.memory) / MB),
          tcpBuffersMb: Math.round(after.tcp / MB),
        }
      : {}),
  };
}

const rounded = (value: number) => Number(value.toPrecision(3));
