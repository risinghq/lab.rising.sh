import { percent, whole, type Sim } from "./sim.ts";

const MINUTES = 20;
const ORDINARY = 20_000;
const VIRAL = 50_000;
const SERVER_LIMIT = 4_000;
const REDIS_LIMIT = 40_000;
const READS_PER_CONNECTION = 200;
const CONNECTIONS = 100;
const FOR_CREATES = 10;
const VIRAL_AT = 3;
const OUTAGE = { from: 9, to: 12 };
const BLOCKED_AT = 15;
const REFILL_SECONDS = 60;

/** Share of ordinary opens that a server's own memory does not answer. */
const MISSES: Record<number, number> = { 0: 1, 1: 0.6, 5: 0.4, 60: 0.2, 600: 0.1 };

export const urlShortener: Sim<"servers" | "local" | "redis" | "reads"> = {
  title: "Survive the viral link",
  story:
    "It is a normal evening with 20,000 opens a second. Then a singer posts one of your links, a Redis machine dies, and the link turns out to be bad.",
  minutes: MINUTES,
  secondsPerPoint: 10,
  events: [
    { minute: VIRAL_AT, label: "A singer posts a link: 50,000 more opens a second" },
    { minute: OUTAGE.from, label: "The Redis machine with that link dies for 3 minutes" },
    { minute: BLOCKED_AT, label: "The link is reported, and you block it" },
  ],
  budget: 70,
  knobs: [
    {
      id: "servers",
      label: "Servers",
      note: "Each one answers 4,000 opens a second.",
      options: [
        { value: 8, label: "8", cost: 16 },
        { value: 14, label: "14", cost: 28 },
        { value: 20, label: "20", cost: 40 },
        { value: 30, label: "30", cost: 60 },
        { value: 40, label: "40", cost: 80 },
      ],
      start: 0,
    },
    {
      id: "local",
      label: "A server keeps a link in its memory for",
      note: "Until the time is over, it asks nobody. It does not hear that a link was blocked.",
      options: [
        { value: 0, label: "Not at all" },
        { value: 1, label: "1 second" },
        { value: 5, label: "5 seconds" },
        { value: 60, label: "1 minute" },
        { value: 600, label: "10 minutes" },
      ],
      start: 0,
    },
    {
      id: "redis",
      label: "Redis machines",
      note: "Plan for 40,000 reads a second on each one. Each holds its own part of the links.",
      options: [
        { value: 1, label: "1", cost: 10 },
        { value: 2, label: "2", cost: 20 },
        { value: 3, label: "3", cost: 30 },
        { value: 5, label: "5", cost: 50 },
      ],
      start: 3,
    },
    {
      id: "reads",
      label: "Postgres reads at once, for each server",
      note: "Postgres accepts 100 connections from all servers together. Creating links needs 10 of them.",
      options: [
        { value: 1, label: "1" },
        { value: 2, label: "2" },
        { value: 4, label: "4" },
        { value: 10, label: "10" },
        { value: 50, label: "50" },
      ],
      start: 4,
    },
  ],
  facts: [
    "The viral link, the 5 seconds and the 100 connections come from the lesson. One server of ours answered 2,500 opens a second with a p99 of 3 ms, and we assume that it can reach 4,000.",
    "The lesson assumes that a Redis machine can answer 100,000 simple reads a second. Here we plan for 40,000, so that it stays quick when a link beside it gets popular. We assume 5 ms for a Postgres read.",
    "We assume how much a server's memory answers for ordinary links: 40% after 1 second, 60% after 5, 80% after a minute and 90% after ten.",
    "One open in 100 that reaches Redis is for a link it does not have.",
  ],

  run({ servers, local, redis, reads }) {
    const misses = MISSES[local]!;
    const connections = servers * reads;
    const postgresLimit = Math.min(connections, CONNECTIONS) * READS_PER_CONNECTION;
    const refusedLine: number[] = [];
    const redisLine: number[] = [];
    const postgresLine: number[] = [];
    const share = { viral: 0, outage: 0 };
    const opens = { viral: 0, outage: 0 };

    for (let t = 0; t < MINUTES * 60; t += 10) {
      const minute = t / 60;
      const viral = minute >= VIRAL_AT && minute < BLOCKED_AT ? VIRAL : 0;
      const down = minute >= OUTAGE.from && minute < OUTAGE.to;
      const refill = Math.max(0, 1 - (t - OUTAGE.to * 60) / REFILL_SECONDS);
      const empty = minute >= OUTAGE.to ? refill : 0;

      const asked = ORDINARY + viral;
      const busy = Math.max(0, asked - servers * SERVER_LIMIT);
      const passing = 1 - busy / asked;

      // The viral link lives on one machine. A server that keeps it asks once for each expiry.
      const viralReads = viral === 0 ? 0 : local === 0 ? viral * passing : servers / local;
      const ordinaryReads = (ORDINARY * passing * misses) / redis;
      const hottest = down ? ordinaryReads : ordinaryReads + viralReads;
      const overRedis = down ? 0 : Math.max(0, hottest - REDIS_LIMIT);

      const usual = ORDINARY * passing * misses * 0.01;
      const lost = down ? ordinaryReads + viralReads : empty * ordinaryReads;
      const toPostgres = usual + lost;
      const overPostgres = Math.max(0, toPostgres - postgresLimit);

      const refused = busy + overRedis + overPostgres;
      refusedLine.push(refused);
      redisLine.push(hottest);
      postgresLine.push(toPostgres);
      if (minute >= OUTAGE.from && minute < OUTAGE.to + 1) {
        share.outage += overPostgres;
        opens.outage += asked;
      } else if (viral > 0) {
        share.viral += refused;
        opens.viral += asked;
      }
    }

    const viralRefused = share.viral / opens.viral;
    const outageRefused = share.outage / opens.outage;
    return {
      lines: [
        { label: "Opens refused", unit: "a second", points: refusedLine },
        {
          label: "Reads on the busiest Redis machine",
          unit: "a second",
          points: redisLine,
          limit: { value: REDIS_LIMIT, label: "its limit" },
        },
        {
          label: "Reads that reach Postgres",
          unit: "a second",
          points: postgresLine,
          limit: { value: postgresLimit, label: "what you allow" },
        },
      ],
      checks: [
        {
          id: "viral",
          label: "The viral link is served: at most 1 open in 1,000 is refused",
          pass: viralRefused <= 0.001,
          seen: refusals(viralRefused),
        },
        {
          id: "outage",
          label: "While Redis is down, Postgres carries what is left",
          pass: outageRefused <= 0.001,
          seen:
            outageRefused === 0
              ? `Postgres got at most ${whole(Math.max(...postgresLine))} reads a second and answered them all.`
              : `${percent(outageRefused)} of the opens waited for a Postgres read that was not allowed.`,
        },
        {
          id: "creates",
          label: "People can still create links",
          pass: connections <= CONNECTIONS - FOR_CREATES,
          seen: `${servers} servers with ${reads} each may take ${whole(connections)} of the 100 connections.`,
        },
        {
          id: "blocked",
          label: "A blocked link is gone within 10 seconds",
          pass: local <= 10,
          seen:
            local === 0
              ? "It was gone at once."
              : `The last server forgot it after ${local} second${local === 1 ? "" : "s"}.`,
        },
      ],
    };
  },
};

function refusals(share: number): string {
  return share === 0 ? "No open was refused." : `${percent(share)} of the opens were refused.`;
}
