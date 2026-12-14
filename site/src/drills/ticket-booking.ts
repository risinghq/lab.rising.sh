import { percent, whole, type Sim } from "./sim.ts";

const MINUTES = 40;
const SEATS = 50_000;
const SEATS_PER_ORDER = 2;
const FANS = 2_000_000;
const HOLD_MS = 20;
const CALLS_PER_CONNECTION = 1000 / HOLD_MS;
const WALK_AWAY = 0.3;
const SECONDS_CHOOSING = 60;
const TARGET_MINUTE = 30;
const TARGET_SOLD = 0.95;
const SLOW_MS = 300;
const TAPS = 2;

/** How long fans who do pay take to fill in the card: minutes, and their share. */
const PAY_TIMES = [
  [1, 0.35],
  [2, 0.3],
  [3, 0.15],
  [5, 0.1],
  [7, 0.06],
  [9, 0.03],
  [11, 0.01],
] as const;

export const ticketBooking: Sim<"connections" | "enter" | "hold" | "map"> = {
  title: "Run the sale",
  story:
    "A stadium show goes on sale with 50,000 seats, and 2 million fans are waiting. Choose how fast they come in, how long a seat stays theirs, and what the database gets.",
  minutes: MINUTES,
  secondsPerPoint: 20,
  events: [{ minute: 0, label: "The sale opens" }],
  budget: 35,
  knobs: [
    {
      id: "enter",
      label: "Fans let in",
      note: "The waiting room opens the door this often. It stops when no seat is free.",
      options: [
        { value: 10, label: "10 a second" },
        { value: 50, label: "50 a second" },
        { value: 200, label: "200 a second" },
        { value: 600, label: "600 a second" },
        { value: 2000, label: "2,000 a second" },
        { value: 10_000, label: "10,000 a second" },
      ],
      start: 5,
    },
    {
      id: "hold",
      label: "A seat is held for",
      note: "When the time is over, the seat goes back on sale.",
      options: [
        { value: 2, label: "2 minutes" },
        { value: 5, label: "5 minutes" },
        { value: 8, label: "8 minutes" },
        { value: 10, label: "10 minutes" },
        { value: 15, label: "15 minutes" },
        { value: 30, label: "30 minutes" },
      ],
      start: 5,
    },
    {
      id: "connections",
      label: "Database connections",
      note: "Each one handles 50 calls a second.",
      options: [
        { value: 10, label: "10", cost: 10 },
        { value: 20, label: "20", cost: 20 },
        { value: 40, label: "40", cost: 40 },
        { value: 80, label: "80", cost: 80 },
      ],
      start: 0,
    },
    {
      id: "map",
      label: "Age of the seat map",
      note: "An old map shows seats that are gone, so fans tap more than once. A new one must be sent to everyone inside.",
      options: [
        { value: 0, label: "Live, read from the database" },
        { value: 1, label: "1 second", cost: 30 },
        { value: 2, label: "2 seconds", cost: 15 },
        { value: 5, label: "5 seconds", cost: 5 },
        { value: 20, label: "20 seconds" },
      ],
      start: 0,
    },
  ],
  facts: [
    "50,000 seats, 2 million fans and 300 ms come from the lesson.",
    "We assume two seats in an order, 20 ms for a call, and that 3 fans in 10 walk away without paying. In our test Postgres alone took about 3 ms. The rest is the network and your server.",
    "We assume that 1 in 100 of the fans who pay need more than ten minutes for it, and 1 in 25 more than eight.",
    "Each second of age in the map costs a fan 0.3 more taps. A live map is read every 2 seconds by everyone who is choosing.",
  ],

  run({ connections, enter, hold, map }) {
    const capacity = connections * CALLS_PER_CONNECTION;
    const tapsPerOrder = 1 + 0.3 * map;
    const seconds = MINUTES * 60;
    const back = new Float64Array(seconds + 31 * 60);
    const sales = new Float64Array(seconds + 31 * 60);

    let free = SEATS;
    let waiting = FANS;
    let queue = 0;
    let sold = 0;
    let payers = 0;
    let lost = 0;
    let slowest = 0;
    let soldAtTarget = 0;
    const soldLine: number[] = [];
    const timeLine: number[] = [];
    let slowestOfPoint = 0;

    for (let t = 0; t < seconds; t++) {
      free += back[t]!;
      sold += sales[t]!;

      const entering = Math.min(enter, waiting, Math.max(0, free / SEATS_PER_ORDER - queue));
      waiting -= entering;
      queue += entering;
      const mapReads = map === 0 ? (entering * SECONDS_CHOOSING) / 2 : 1 / map;
      const forOrders = Math.max(capacity - mapReads, capacity * 0.05);
      const orders = Math.min(queue, forOrders / tapsPerOrder);
      const load = Math.min((orders * tapsPerOrder + mapReads) / capacity, 0.95);
      queue -= orders;
      const answer = HOLD_MS / (1 - load) + ((queue * tapsPerOrder) / forOrders) * 1000;
      slowest = Math.max(slowest, answer);
      slowestOfPoint = Math.max(slowestOfPoint, answer);

      const seats = orders * SEATS_PER_ORDER;
      free -= seats;
      const lapse = t + hold * 60;
      back[lapse]! += seats * WALK_AWAY;
      for (const [minutes, share] of PAY_TIMES) {
        const part = seats * (1 - WALK_AWAY) * share;
        payers += part;
        if (minutes <= hold) sales[t + minutes * 60]! += part;
        else {
          lost += part;
          back[lapse]! += part;
        }
      }

      if (t === TARGET_MINUTE * 60 - 1) soldAtTarget = sold / SEATS;
      if (t % 20 === 19) {
        soldLine.push(sold);
        timeLine.push(slowestOfPoint);
        slowestOfPoint = 0;
      }
    }

    const lostShare = lost / payers;
    return {
      lines: [
        {
          label: "Seats sold",
          unit: "seats",
          points: soldLine,
          limit: { value: SEATS * TARGET_SOLD, label: "95% of the seats" },
        },
        {
          label: "Time of a call to the database",
          unit: "ms",
          points: timeLine,
          limit: { value: SLOW_MS, label: "300 ms" },
        },
      ],
      checks: [
        {
          id: "sold",
          label: "95% of the seats are sold after 30 minutes",
          pass: soldAtTarget >= TARGET_SOLD,
          seen: `${percent(soldAtTarget)} were sold by then.`,
        },
        {
          id: "fast",
          label: "The database answers within 300 ms",
          pass: slowest <= SLOW_MS,
          seen:
            slowest <= SLOW_MS
              ? `The slowest moment was ${whole(slowest)} ms.`
              : `At the worst moment a fan waited ${slowest < 1000 ? `${whole(slowest)} ms` : `${whole(slowest / 1000)} seconds`}.`,
        },
        {
          id: "map",
          label: "A fan needs at most 2 taps to get a seat",
          pass: tapsPerOrder <= TAPS,
          seen: `On average it took ${tapsPerOrder.toLocaleString("en", { maximumFractionDigits: 1 })}.`,
        },
        {
          id: "kept",
          label: "At most 2 in 100 lose the seat while they pay",
          pass: lostShare <= 0.02,
          seen:
            lostShare === 0
              ? "Nobody lost a seat while paying."
              : `${percent(lostShare)} of the fans who wanted to pay were too late.`,
        },
      ],
    };
  },
};
