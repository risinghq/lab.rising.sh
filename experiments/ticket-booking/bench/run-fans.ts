/** A process that sends holds to Postgres, at a fixed rate or as fast as the answers come. */
import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { Seats, type Hold } from "../src/seats";
import { EVENT, SEATS } from "./lab";
import { ClickedSeats, SkippingSeats } from "./other-holds";

export interface Crowd {
  url: string;
  connections: number;
  seconds: number;
  /** Fans that arrive each second. Without it, each connection sends one hold after the other. */
  perSecond?: number;
  seatsEach: number;
  /** Fans choose among the first seats of the event, this many. */
  among?: number;
  /** Fans choose neighbours that the map of the last second showed as open. */
  useMap?: boolean;
  /** Which way to take the seats. */
  how?: "in order" | "as clicked" | "skip locked";
  holdSeconds?: number;
}

export interface FansSettings extends Crowd {
  number: number;
}

export interface FansResult {
  held: number[];
  taken: number[];
  holds: number;
  refusals: number;
  /** Fans that saw no open seats and did not ask. */
  tooLate: number;
  errors: Record<string, number>;
  waiting: number;
  unanswered: number;
}

const LAST_ANSWERS_MS = 10_000;
const settings: FansSettings = JSON.parse(Bun.env.SETTINGS!);
const { among = SEATS, seatsEach } = settings;
const sql = new SQL(settings.url, { max: settings.connections });
const Kind = { "in order": Seats, "as clicked": ClickedSeats, "skip locked": SkippingSeats }[settings.how ?? "in order"];
const seats = new Kind(sql, settings.holdSeconds);

const held = new Histogram();
const taken = new Histogram();
const result = { holds: 0, refusals: 0, tooLate: 0, errors: {} as Record<string, number>, waiting: 0, unanswered: 0 };
let open = 0;
let fans = settings.number * 100_000_000;
let pairs: number[] = [];

await Promise.all(Array.from({ length: settings.connections }, () => sql`SELECT pg_sleep(0.05)`));
if (settings.useMap) await readMap();
const started = new Promise<number>((resolve) => process.once("message", resolve));
process.send!("ready");
const startAt = await started;
const elapsedMs = () => performance.timeOrigin + performance.now() - startAt;
const endMs = settings.seconds * 1000;
while (elapsedMs() < 0) await Bun.sleep(1);
const reader = settings.useMap ? setInterval(readMap, 1000) : null;
await (settings.perSecond ? arrive(settings.perSecond) : repeat());
if (reader) clearInterval(reader);
process.send!({ ...result, held: held.buckets, taken: taken.buckets } satisfies FansResult);

async function arrive(perSecond: number) {
  for (let sent = 0; elapsedMs() < endMs; await nextTurn())
    for (; (sent * 1000) / perSecond < Math.min(elapsedMs(), endMs); sent++) void ask((sent * 1000) / perSecond);
  while (open && elapsedMs() < endMs + LAST_ANSWERS_MS) await nextTurn();
  result.unanswered = open;
}

async function repeat() {
  const one = async () => {
    while (elapsedMs() < endMs) await ask(elapsedMs());
  };
  await Promise.all(Array.from({ length: settings.connections }, one));
}

async function ask(dueMs: number) {
  const wanted = choose();
  if (!wanted) return void result.tooLate++;
  result.waiting = Math.max(result.waiting, ++open);
  let hold: Hold;
  try {
    hold = await seats.hold(EVENT, ++fans, wanted);
  } catch (error) {
    const { code, errno } = error as { code?: string; errno?: string };
    const name = String(errno ?? code ?? error);
    result.errors[name] = (result.errors[name] ?? 0) + 1;
    return;
  } finally {
    open--;
  }
  (hold.ok ? held : taken).add(elapsedMs() - dueMs);
  result[hold.ok ? "holds" : "refusals"]++;
}

/** Different seats in the order of the clicks, or null when the map shows nothing open. */
function choose(): number[] | null {
  if (settings.useMap) {
    const first = pairs[Math.floor(Math.random() * pairs.length)];
    return first === undefined ? null : Array.from({ length: seatsEach }, (_, i) => first + i);
  }
  const chosen = new Set<number>();
  while (chosen.size < seatsEach) chosen.add(1 + Math.floor(Math.random() * among));
  return [...chosen];
}

async function readMap() {
  const map = await seats.map(EVENT);
  const next: number[] = [];
  for (let seat = 0; seat + seatsEach <= map.length; seat += seatsEach)
    if (!map.slice(seat, seat + seatsEach).includes("x")) next.push(seat + 1);
  pairs = next;
}

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
