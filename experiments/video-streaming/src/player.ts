/**
 * Plays the film once on every trip, choosing each next piece's size by one
 * rule, and prints what the viewer saw as one JSON line.
 */
import { Link, type Step } from "./trace";

export type Rule = "top" | "lowest" | "throughput" | "buffer";

interface Settings {
  port: number;
  rule: Rule;
  /** Kilobits a second of each rung, lowest first, as the playlist states them. */
  kbps: number[];
  names: string[];
  filmSeconds: number;
  /** The viewer leaves this long after pressing play, finished or not. */
  leaveSeconds: number;
  pieceSeconds: number;
  bufferSeconds: number;
  rttMs: number;
  trips: string;
}

const settings: Settings = JSON.parse(Bun.env.SETTINGS!);
const { port, rule, kbps, names, filmSeconds, leaveSeconds, pieceSeconds, bufferSeconds, rttMs } = settings;
const trips = (await Bun.file(settings.trips).json()) as Step[][];
const pieces = Math.ceil(filmSeconds / pieceSeconds);

/** The buffer-based rule's reservoir and cushion, after Huang et al., 2014, scaled to a 30 s buffer. */
const RESERVOIR = 5;
const CUSHION = 20;

interface Seen {
  stallSeconds: number;
  stalls: number;
  startupSeconds: number;
  /** Mean kilobits a second of the pieces that arrived. */
  meanKbps: number;
  switches: number;
  /** Seconds of the film that arrived before the viewer left. */
  watchedSeconds: number;
  left: boolean;
  /** Bytes the server sent, against what the trip's network could carry while it sent. */
  pacing: number;
}

const seen = await Promise.all(trips.map((steps, trip) => play(trip, new Link(steps))));
console.log(JSON.stringify(seen));
process.exit(0);

async function play(trip: number, link: Link): Promise<Seen> {
  const start = Date.now();
  const leave = start + leaveSeconds * 1000;
  const recent: number[] = [];
  let buffer = 0;
  let last = start;
  let playing = false;
  let startupSeconds = 0;
  let stallSeconds = 0;
  let stalls = 0;
  let bits = 0;
  let switches = 0;
  let rung = -1;
  let received = 0;
  let carried = 0;
  let watchedSeconds = 0;
  let left = false;

  /** Plays what the buffer holds until now, and counts the time the picture froze. */
  const drain = (now: number) => {
    const elapsed = (now - last) / 1000;
    last = now;
    if (!playing) return;
    if (elapsed <= buffer) buffer -= elapsed;
    else {
      stallSeconds += elapsed - buffer;
      stalls++;
      buffer = 0;
    }
  };

  for (let n = 0; n < pieces; n++) {
    const full = buffer - (bufferSeconds - pieceSeconds);
    if (playing && full > 0) {
      await Bun.sleep(full * 1000);
      drain(Date.now());
    }
    const next = choose(recent, buffer);
    if (rung >= 0 && next !== rung) switches++;
    rung = next;
    const asked = Date.now();
    let bytes: number;
    try {
      // A dead stretch can outlast Bun's 5 minute idle limit, so the only limit is the viewer leaving.
      const response = await fetch(`http://127.0.0.1:${port}/piece/${names[rung]}/${String(n).padStart(4, "0")}.ts`, {
        headers: { "x-trip": String(trip), "x-start": String(start) },
        signal: AbortSignal.timeout(Math.max(0, leave - asked)),
        timeout: false,
      });
      bytes = (await response.bytes()).length;
    } catch (error) {
      if (Date.now() < leave) throw error;
      drain(leave);
      if (!playing) startupSeconds = leaveSeconds;
      left = true;
      break;
    }
    const arrived = Date.now();
    drain(arrived);
    const seconds = Math.min(pieceSeconds, filmSeconds - n * pieceSeconds);
    buffer += seconds;
    watchedSeconds += seconds;
    bits += bytes * 8;
    received += bytes;
    carried += link.bytesBy(arrived - start) - link.bytesBy(asked + rttMs - start);
    recent.push((bytes * 8) / (arrived - asked));
    if (!playing) {
      playing = true;
      startupSeconds = (arrived - start) / 1000;
    }
  }
  return {
    stallSeconds: round(stallSeconds),
    stalls,
    startupSeconds: round(startupSeconds),
    meanKbps: watchedSeconds ? Math.round(bits / watchedSeconds / 1000) : 0,
    switches,
    watchedSeconds,
    left,
    pacing: carried ? round(received / carried, 3) : 0,
  };
}

/** The rung for the next piece. */
function choose(recent: number[], buffer: number): number {
  const top = kbps.length - 1;
  if (rule === "top") return top;
  if (rule === "lowest") return 0;
  if (rule === "throughput") {
    if (!recent.length) return 0;
    const last3 = recent.slice(-3);
    const estimate = (0.8 * last3.reduce((sum, value) => sum + value, 0)) / last3.length;
    return highestUnder(estimate);
  }
  if (buffer <= RESERVOIR) return 0;
  if (buffer >= RESERVOIR + CUSHION) return top;
  return highestUnder(kbps[0]! + ((buffer - RESERVOIR) / CUSHION) * (kbps[top]! - kbps[0]!));
}

function highestUnder(limit: number): number {
  let best = 0;
  kbps.forEach((rate, i) => {
    if (rate <= limit) best = i;
  });
  return best;
}

function round(n: number, places = 2) {
  return Number(n.toFixed(places));
}
