import { percent, whole, type Sim } from "./sim.ts";

const MINUTES = 10;
const SERVERS = 30;
const HONEST = 50_000;
const SHARD_LIMIT = 25_000;
const REQUEST_MS = 50;
const SLOTS = SERVERS * 130;
const KEY_RATE = 10_000 / 60;
const LOOP = 20_000;
const BATCH = { at: 60, seconds: 10, requests: 10_000, times: 3 };
const LOOP_AT = { from: 120, to: 480 };
const SILENT = { from: 240, to: 360 };
/** Share of honest requests refused by a server that only has its part of the limit. */
const UNEVEN = 0.01;
/** Share of calls to a healthy Redis that take longer than a 1 ms timeout. */
const SLOWER_THAN_1_MS = 0.2;

export const REFUSE = 0;
export const ALLOW = 1;
export const LOCAL = 2;

export const rateLimiter: Sim<"shards" | "saved" | "remember" | "timeout" | "silent"> = {
  title: "Protect the API",
  story:
    "Your API serves 50,000 requests a second, and every one is checked against its key's limit. In the next ten minutes a customer's script gets stuck in a loop, and Redis goes silent.",
  minutes: MINUTES,
  secondsPerPoint: 5,
  events: [
    { minute: 1, label: "Honest customers send their hourly batch, at 3 times their limit" },
    { minute: 2, label: "One script gets stuck: 20,000 requests a second" },
    { minute: 4, label: "Redis goes silent for 2 minutes" },
    { minute: 8, label: "The customer repairs the script" },
  ],
  budget: 35,
  knobs: [
    {
      id: "shards",
      label: "Redis machines",
      note: "Plan for 25,000 checks a second on each one. One key lives on one machine.",
      options: [
        { value: 1, label: "1", cost: 10 },
        { value: 2, label: "2", cost: 20 },
        { value: 3, label: "3", cost: 30 },
        { value: 4, label: "4", cost: 40 },
        { value: 6, label: "6", cost: 60 },
      ],
      start: 0,
    },
    {
      id: "saved",
      label: "A quiet key may save up",
      note: "The size of its bucket. Saved requests can all be sent at once.",
      options: [
        { value: 1, label: "1 second of its limit" },
        { value: 10, label: "10 seconds" },
        { value: 60, label: "1 minute" },
        { value: 600, label: "10 minutes" },
      ],
      start: 0,
    },
    {
      id: "remember",
      label: "A server remembers a refusal for",
      note: "Meanwhile it refuses that key without asking Redis.",
      options: [
        { value: 0, label: "Not at all" },
        { value: 1, label: "1 second" },
        { value: 60, label: "1 minute" },
        { value: 600, label: "10 minutes" },
      ],
      start: 0,
    },
    {
      id: "timeout",
      label: "Wait for Redis at most",
      note: "A healthy Redis answers most checks within 1 ms, and nearly all within 5.",
      options: [
        { value: 1, label: "1 ms" },
        { value: 5, label: "5 ms" },
        { value: 50, label: "50 ms" },
        { value: 1000, label: "1 second" },
      ],
      start: 3,
    },
    {
      id: "silent",
      label: "When Redis does not answer",
      note: "Each server decides alone.",
      options: [
        { value: REFUSE, label: "Refuse the request" },
        { value: ALLOW, label: "Allow the request" },
        { value: LOCAL, label: "Use 1/30 of the limit" },
      ],
      start: 0,
    },
  ],
  facts: [
    "30 servers, 50,000 requests a second, 50 ms for a request and the plan of 10,000 a minute come from the lesson.",
    "One Redis of ours made 50,000 checks a second, but its slowest 1% took longer than 5 ms. So we plan for 25,000 on each machine, as the lesson does. We assume 130 requests at once for one server. That makes 3,900 places in the API.",
    "A server with a thirtieth of the limit refuses 1 in 100 honest requests. We measured that with a load balancer that gives each request to the next server.",
    "We assume that 1 check in 5 takes longer than 1 ms.",
  ],

  run({ shards, saved, remember, timeout, silent }) {
    const placesLine: number[] = [];
    const hotLine: number[] = [];
    const honest: { asked: number; refused: number; silent: boolean }[] = [];
    let bucket = saved * KEY_RATE;
    const loopPerMinute: number[] = Array(MINUTES).fill(0);
    let mostPlaces = 0;
    let placesOfPoint = 0;

    for (let t = 0; t < MINUTES * 60; t++) {
      const down = t >= SILENT.from && t < SILENT.to;
      const looping = t >= LOOP_AT.from && t < LOOP_AT.to;
      const inBatch = t >= BATCH.at && t < BATCH.at + BATCH.seconds;
      const asked = HONEST + (inBatch ? BATCH.requests : 0);

      const loopChecks = !looping ? 0 : remember === 0 ? LOOP : SERVERS / remember;
      const perShard = asked / shards;
      const hot = perShard + loopChecks;

      // A machine over its limit builds a queue, so every call to it runs out of time.
      const hotLost = down || hot > SHARD_LIMIT;
      const allLost = down || perShard > SHARD_LIMIT;
      const early = timeout <= 1 ? SLOWER_THAN_1_MS : 0;
      const unanswered = allLost ? 1 : hotLost ? 1 / shards : early;
      const loopUnanswered = hotLost ? 1 : early;

      const unansweredRefused = silent === REFUSE ? 1 : silent === LOCAL ? UNEVEN : 0;
      let refused = asked * unanswered * unansweredRefused;
      if (inBatch) {
        const wanted = BATCH.times * BATCH.seconds;
        const over = Math.max(0, wanted - BATCH.seconds - saved) / wanted;
        refused += BATCH.requests * (1 - unanswered) * over;
      }

      let loopIn = 0;
      if (looping) {
        bucket = Math.min(saved * KEY_RATE, bucket + KEY_RATE);
        const exact = Math.min(LOOP, Math.max(KEY_RATE, bucket));
        bucket = Math.max(0, bucket - exact);
        const alone = silent === ALLOW ? LOOP : silent === LOCAL ? KEY_RATE : 0;
        loopIn = exact * (1 - loopUnanswered) + alone * loopUnanswered;
        loopPerMinute[Math.floor(t / 60)]! += loopIn;
      }

      const served = asked - refused + loopIn;
      const waits = (asked + loopChecks) * unanswered * timeout;
      const places = (served * REQUEST_MS + waits) / 1000;
      mostPlaces = Math.max(mostPlaces, places);
      placesOfPoint = Math.max(placesOfPoint, places);

      const minute = Math.floor(t / 60);
      honest[minute] ??= { asked: 0, refused: 0, silent: down };
      honest[minute].asked += asked;
      honest[minute].refused += refused;

      if (t % 5 === 4) {
        placesLine.push(placesOfPoint);
        hotLine.push(down ? 0 : hot);
        placesOfPoint = 0;
      }
    }

    const worst = (whileSilent: boolean) =>
      Math.max(
        ...honest
          .filter((minute) => minute.silent === whileSilent)
          .map((minute) => minute.refused / minute.asked),
      );
    const refusedUp = worst(false);
    const refusedSilent = worst(true);
    const mostOfLoop = Math.max(...loopPerMinute);

    return {
      lines: [
        {
          label: "Requests inside the API",
          unit: "at once",
          points: placesLine,
          limit: { value: SLOTS, label: "its 3,900 places" },
        },
        {
          label: "Checks on the busiest Redis machine",
          unit: "a second",
          points: hotLine,
          limit: { value: SHARD_LIMIT, label: "its limit" },
        },
      ],
      checks: [
        {
          id: "places",
          label: "The API always has a free place",
          pass: mostPlaces <= SLOTS,
          seen: `It needed ${whole(mostPlaces)} of its 3,900 places at the worst moment.`,
        },
        {
          id: "honest",
          label: "Honest customers: at most 3 in 1,000 refused in any minute",
          pass: refusedUp <= 0.003,
          seen: `In the worst minute, ${percent(refusedUp)} were refused.`,
        },
        {
          id: "silent",
          label: "While Redis is silent: at most 5 in 100 refused",
          pass: refusedSilent <= 0.05,
          seen: `${percent(refusedSilent)} were refused.`,
        },
        {
          id: "loop",
          label: "In any minute, the stuck script gets at most twice its limit",
          pass: mostOfLoop <= 2 * KEY_RATE * 60,
          seen: `In its best minute it got ${whole(mostOfLoop)} requests through. Its limit is 10,000.`,
        },
        {
          id: "repaired",
          label: "After the repair, the customer is back within 10 seconds",
          pass: remember <= 10,
          seen:
            remember === 0
              ? "The customer was back at once."
              : `The last server let the customer in after ${remember} second${remember === 1 ? "" : "s"}.`,
        },
      ],
    };
  },
};
