/** A process of guests: they fight for one kind of room, book at a fixed rate, or search. */
import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { METHODS, search, type Method, type Stay } from "../src/booking";
import { CITIES, CONTENDED, CONTENTION, NIGHTS, ROOM_TYPES, SEARCH } from "./settings";

export type Guests =
  | { role: "contend"; method: Method; connections: number }
  | { role: "book"; perSecond: number; connections: number; seconds: number }
  | { role: "search"; connections: number; seconds: number };

export type GuestsSettings = Guests & { primaryUrl: string; copyUrl: string; searchOnCopy?: boolean; number: number };

export interface GuestsResult {
  booked: number;
  full: number;
  /** Bookings that were still deadlocked after every retry. */
  gaveUp: number;
  deadlocks: number;
  /** Bookings the check on the table refused. */
  checkRefused: number;
  bookMs: number[];
  searches: number;
  searchMs: number[];
  /** Searches that found nothing free. */
  noOffer: number;
  /** Bookings of the first result of a search, and how many found it full by then. */
  fromSearch: { booked: number; full: number };
  errors: Record<string, number>;
  unanswered: number;
}

const DEADLOCK = "40P01";
const CHECK = "23514";
const LAST_ANSWERS_MS = 10_000;
const CONTEND_LIMIT_MS = 120_000;

const settings: GuestsSettings = JSON.parse(Bun.env.SETTINGS!);
const primary = new SQL(settings.primaryUrl, { max: settings.connections });
const searchSql = settings.searchOnCopy ? new SQL(settings.copyUrl, { max: settings.connections }) : primary;
const bookMs = new Histogram();
const searchMs = new Histogram();
const result = {
  booked: 0,
  full: 0,
  gaveUp: 0,
  deadlocks: 0,
  checkRefused: 0,
  searches: 0,
  noOffer: 0,
  fromSearch: { booked: 0, full: 0 },
  errors: {} as Record<string, number>,
  unanswered: 0,
};
let guest = settings.number * 100_000_000;

await Promise.all(Array.from({ length: settings.connections }, () => primary`SELECT 1`));
if (searchSql !== primary) await Promise.all(Array.from({ length: settings.connections }, () => searchSql`SELECT 1`));
const started = new Promise<number>((resolve) => process.once("message", resolve));
process.send!("ready");
const startAt = await started;
const elapsedMs = () => performance.timeOrigin + performance.now() - startAt;
while (elapsedMs() < 0) await Bun.sleep(1);

if (settings.role === "contend") await contend(settings.method);
else if (settings.role === "book") await arrive(settings.perSecond, settings.seconds * 1000);
else await searchFor(settings.seconds * 1000);
process.send!({ ...result, bookMs: bookMs.buckets, searchMs: searchMs.buckets } satisfies GuestsResult);

/** Every guest wants the same kind of room, and stops after a few full answers in a row. */
async function contend(method: Method) {
  const one = async () => {
    for (let fullInARow = 0; fullInARow < CONTENTION.givesUpAfter && elapsedMs() < CONTEND_LIMIT_MS; ) {
      const nights = 1 + Math.floor(Math.random() * CONTENTION.longestStay);
      const stay = { roomType: CONTENDED.roomType, firstNight: Math.floor(Math.random() * (CONTENDED.nights - nights + 1)), nights, guest: ++guest };
      const answer = await book(method, stay);
      fullInARow = answer === "full" ? fullInARow + 1 : 0;
    }
  };
  await Promise.all(Array.from({ length: settings.connections }, one));
}

/** Guests who already chose arrive at a fixed rate, whatever the searches do. */
async function arrive(perSecond: number, endMs: number) {
  let open = 0;
  const one = async (dueMs: number) => {
    open++;
    await book("one statement", anyStay(), dueMs);
    open--;
  };
  for (let sent = 0; elapsedMs() < endMs; await nextTurn())
    for (; (sent * 1000) / perSecond < Math.min(elapsedMs(), endMs); sent++) void one((sent * 1000) / perSecond);
  while (open && elapsedMs() < endMs + LAST_ANSWERS_MS) await nextTurn();
  result.unanswered = open;
}

/** Guests who look at a city for some nights, one search after the other, and sometimes book. */
async function searchFor(endMs: number) {
  const one = async () => {
    while (elapsedMs() < endMs) {
      const nights = 1 + Math.floor(Math.random() * SEARCH.longestStay);
      const city = Math.floor(Math.random() * CITIES);
      const firstNight = Math.floor(Math.random() * (NIGHTS - nights + 1));
      const askedMs = elapsedMs();
      const offers = await attempt(() => search(searchSql, city, firstNight, nights));
      if (!offers) continue;
      searchMs.add(elapsedMs() - askedMs);
      result.searches++;
      if (!offers.length) result.noOffer++;
      else if (Math.random() * SEARCH.booksOneIn < 1) {
        const answer = await book("one statement", { roomType: offers[0]!.roomType, firstNight, nights, guest: ++guest });
        if (answer) result.fromSearch[answer]++;
      }
    }
  };
  await Promise.all(Array.from({ length: settings.connections }, one));
}

/** One booking, tried again after a deadlock. Its time runs from when it was due. */
async function book(method: Method, stay: Stay, dueMs = elapsedMs()) {
  for (let tries = 0; tries <= CONTENTION.retries; tries++) {
    try {
      const answer = await METHODS[method](primary, stay);
      bookMs.add(elapsedMs() - dueMs);
      result[answer === "booked" ? "booked" : "full"]++;
      return answer;
    } catch (error) {
      const code = codeOf(error);
      if (code === DEADLOCK) {
        result.deadlocks++;
        continue;
      }
      if (code === CHECK) {
        result.checkRefused++;
        return null;
      }
      count(code);
      return null;
    }
  }
  result.gaveUp++;
  return null;
}

async function attempt<T>(work: () => Promise<T>): Promise<T | null> {
  try {
    return await work();
  } catch (error) {
    count(codeOf(error));
    return null;
  }
}

function anyStay(): Stay {
  const nights = 1 + Math.floor(Math.random() * SEARCH.longestStay);
  return {
    roomType: 1 + Math.floor(Math.random() * ROOM_TYPES),
    firstNight: Math.floor(Math.random() * (NIGHTS - nights + 1)),
    nights,
    guest: ++guest,
  };
}

function codeOf(error: unknown): string {
  const { errno, code } = error as { errno?: string; code?: string };
  return String(errno ?? code ?? error);
}

const count = (name: string) => void (result.errors[name] = (result.errors[name] ?? 0) + 1);

function nextTurn(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}
