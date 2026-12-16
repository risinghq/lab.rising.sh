/** Draws the findings from the results as the SVGs that the README and the lesson embed. Each chart needs its run in the first sitting. */

import { barChart } from "@lab/bench-kit/bar-chart";
import type { clock } from "./runs/clock";
import type { database } from "./runs/database";
import type { log } from "./runs/log";
import type { speed } from "./runs/speed";
import type { threads } from "./runs/threads";

interface Sitting {
  speed?: Awaited<ReturnType<typeof speed>>;
  threads?: Awaited<ReturnType<typeof threads>>;
  database?: Awaited<ReturnType<typeof database>>;
  log?: Awaited<ReturnType<typeof log>>;
  clock?: Awaited<ReturnType<typeof clock>>;
}

const results: { sittings: Sitting[] } = await Bun.file(new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url)).json();
const sitting = results.sittings[0]!;
const rate = (n: number) => `${n.toLocaleString("en", { notation: "compact", maximumFractionDigits: 1 })}/s`;
const count = (n: number) => n.toLocaleString("en");
const median = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;

async function draw(name: string, svg: string): Promise<void> {
  await Bun.write(new URL(`../charts/${name}.svg`, import.meta.url), svg);
}

if (sitting.speed) {
  const stocks = sitting.speed.map(({ symbol, rounds }) => ({ symbol, value: median(rounds.map((round) => round.eventsPerSecond)) }));
  const slowest = Math.min(...stocks.map(({ value }) => value));
  await draw(
    "speed",
    barChart({
      title: `One thread matches more than ${Math.floor(slowest / 1e6)} million orders a second`,
      subtitle: "Orders matched each second on one thread, from an empty book, the middle of three rounds",
      description: `Each stock's whole day of orders, matched in memory on one thread. The slowest stock went at ${rate(slowest)}.`,
      bars: stocks.map(({ symbol, value }) => ({ label: symbol, value, said: rate(value) })),
    }),
  );
}

if (sitting.threads) {
  const { rows, symbol } = sitting.threads;
  const names: Record<string, string> = { racing: "no lock", queued: "take turns", own: "a stock each" };
  const wrong = Math.max(...rows.filter((row) => row.mode === "racing").map((row) => row.wrong));
  await draw(
    "threads",
    barChart({
      title: "More threads on one book give wrong trades or no speed",
      subtitle: `Threads on ${symbol}'s one book, or on a stock each: orders a second, and orders traded wrong`,
      description: `Threads that share ${symbol}'s book with no lock traded wrong shares on up to ${count(wrong)} orders. Taking turns kept every trade right and went slower with each thread. Threads with a stock each never shared a book.`,
      bars: rows.map(({ mode, threads, eventsPerSecond, wrong }) => ({
        label: `${threads} thread${threads === 1 ? "" : "s"}, ${names[mode]}`,
        value: eventsPerSecond,
        said: wrong ? `${rate(eventsPerSecond)}, ${count(wrong)} wrong` : rate(eventsPerSecond),
      })),
    }),
  );
}

if (sitting.database && sitting.log) {
  const commits = sitting.database.rows.map(({ connections, ordersPerSecond }) => ({
    label: `Postgres, ${connections} connection${connections === 1 ? "" : "s"}`,
    value: ordersPerSecond,
  }));
  const logs = sitting.log.rows.map(({ way, ordersPerSecond }) => ({ label: way === "flush together, with a copy" ? "Log and a copy" : `Log, ${way}`, value: ordersPerSecond }));
  const together = sitting.log.rows.find(({ way }) => way === "flush together")!.ordersPerSecond;
  const best = Math.max(...commits.map(({ value }) => value));
  await draw(
    "durable",
    barChart({
      title: `A log that flushes orders together keeps ${Math.round(together / best)} times as many as a database`,
      subtitle: "Orders a second confirmed only once they are on disk",
      description: `Postgres committed at most ${rate(best)}, with an order and its trades in one transaction. A log of its own, flushing every order that arrived during the last flush, kept ${rate(together)}.`,
      bars: [...commits, ...logs].map(({ label, value }) => ({ label, value, said: rate(value) })),
    }),
  );
}

if (sitting.clock) {
  const { variants, events } = sitting.clock;
  const names = { log: "order's own time", live: "clock, day's pace", fast: "clock, full speed" } as const;
  await draw(
    "clock",
    barChart({
      title: "Only the time written on each order gives the same trades every run",
      subtitle: `Orders, of ${count(events)} in one minute, that traded other shares than the first run`,
      description: "Each run replays the same minute with expiring orders. Reading the time from the order gives the same trades each run. Reading the machine's clock moves an expiry before or after the order it should follow.",
      bars: variants.map(({ clock, run, differ }) => ({ label: `${names[clock]}, run ${run + 1}`, value: differ, said: count(differ) })),
    }),
  );
}
