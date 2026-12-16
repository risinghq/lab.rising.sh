/** Plays many viewers of the stream at once, and a few whose connection takes nothing. */
import { Histogram } from "@lab/bench-kit/histogram";
import { randomBytes } from "node:crypto";
import { connect, type Socket } from "node:net";
import type { Frame } from "../src/protocol";
import { serve } from "./crew";

export interface ViewerSettings {
  /** host:port of the servers. Several addresses give more ports for connections. */
  servers: string[];
}

export interface Audience {
  viewers: number;
  /** Connections that stop reading as soon as they are open. */
  slow: number;
  perSecond: number;
}

/**
 * `measure` and `hold` open and close the window, in milliseconds since 1970. A frame counts
 * when it arrives inside it, and a line or a removal when it was written inside it.
 */
export type Order =
  | { connect: Audience }
  | { measure: number }
  | { hold: number }
  | "result"
  | "disconnect";

export interface Result {
  /** Frames and bytes that every viewer got, all added up. */
  frames: number;
  bytes: number;
  /** Viewers that read each frame through, with what they read. */
  readers: number;
  lines: number;
  removed: number;
  /** From the moment a line was written to the moment a reader had it, in ms. */
  lag: number[];
  /** Viewers whose connection the server closed. A slow one reads nothing, so it cannot tell. */
  closed: number;
}

/** One viewer in this many reads its frames through. The others only count them. */
const READ_ONE_IN = 20;

const { index, of, servers }: ViewerSettings & { index: number; of: number } = JSON.parse(
  Bun.env.SETTINGS!,
);
const now = () => performance.timeOrigin + performance.now();

let viewers: WebSocket[] = [];
let slowOnes: Socket[] = [];
let readers = 0;
let isOver = false;
let from = Infinity;
let to = Infinity;
let result: Result;
let lag: Histogram;
clear();

function clear(): void {
  lag = new Histogram();
  result = { frames: 0, bytes: 0, readers: 0, lines: 0, removed: 0, lag: [], closed: 0 };
}

const inside = (at: number) => from <= at && at < to;

const serverOf = (i: number) => servers[i % servers.length]!;

function watch(i: number): Promise<void> {
  const opened = Promise.withResolvers<void>();
  const viewer = new WebSocket(`ws://${serverOf(i)}/watch`);
  viewer.binaryType = "arraybuffer";
  const reads = i % READ_ONE_IN === 0;
  if (reads) readers++;
  viewer.onopen = () => opened.resolve();
  viewer.onerror = () => opened.reject(new Error(`Viewer ${i} could not connect`));
  viewer.onclose = () => void (isOver || result.closed++);
  viewer.onmessage = ({ data }: MessageEvent<ArrayBuffer>) => {
    const arrived = now();
    if (inside(arrived)) {
      result.frames++;
      result.bytes += data.byteLength;
    }
    if (!reads) return;
    const frame: Frame = JSON.parse(Buffer.from(data).toString());
    result.removed += frame.removed.filter((removal) => inside(removal.at)).length;
    for (const line of frame.lines) {
      if (!inside(line.at)) continue;
      result.lines++;
      lag.add(arrived - line.at);
    }
  };
  viewers.push(viewer);
  return opened.promise;
}

/** Asks for the stream, then reads nothing more, so what the server sends piles up. */
function stall(i: number): Promise<void> {
  const opened = Promise.withResolvers<void>();
  const [host, port] = serverOf(i).split(":");
  const socket = connect(Number(port), host!, () => {
    socket.write(
      "GET /watch HTTP/1.1\r\nHost: lab\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
        `Sec-WebSocket-Key: ${randomBytes(16).toString("base64")}\r\n` +
        "Sec-WebSocket-Version: 13\r\n\r\n",
    );
  });
  socket.once("data", () => {
    socket.pause();
    opened.resolve();
  });
  socket.on("error", () => {});
  slowOnes.push(socket);
  return opened.promise;
}

async function open({ viewers: count, slow, perSecond }: Audience): Promise<void> {
  isOver = false;
  const mine = (total: number) => Array.from({ length: total }, (_, i) => i).filter((i) => i % of === index);
  const began = now();
  const waits: Promise<void>[] = [];
  for (const [n, i] of mine(count).entries()) {
    while (((now() - began) / 1000) * (perSecond / of) < n) await Bun.sleep(2);
    waits.push(watch(i));
  }
  for (const i of mine(slow)) waits.push(stall(i));
  await Promise.all(waits);
}

serve<Order, Result | null>(async (order) => {
  if (order === "result") {
    return { ...result, readers, lag: lag.buckets };
  } else if (order === "disconnect") {
    isOver = true;
    for (const viewer of viewers) viewer.close();
    for (const socket of slowOnes) socket.destroy();
    viewers = [];
    slowOnes = [];
    readers = 0;
  } else if ("measure" in order) {
    clear();
    from = order.measure;
    to = Infinity;
  } else if ("hold" in order) {
    to = order.hold;
  } else await open(order.connect);
  return null;
});
