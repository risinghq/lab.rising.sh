/** Draws the two findings from results.json as the SVGs the README embeds. */
import results from "../results.json";
import { lineChart, type LineChart } from "./line-chart";

const BLUE = "#2563eb";
const RED = "#dc2626";

const expiry = results.campaignExpires;
// The first round had the least other work on the machine.
const [capped] = results.redisEmptied.slowPostgresCap;
const [queued] = results.redisEmptied.slowPostgresNoCap;
const inSeconds = (milliseconds: number[]) => milliseconds.map((ms) => ms / 1000);

const charts: Record<string, LineChart> = {
  "expired-campaign": {
    title: "Dropping expired links from the cache loads the database",
    subtitle: "Postgres reads a second, with 2,000 opens a second on 1,000 links that expire together.",
    description:
      "When the cache entry ends at the link's expiry, Postgres reads go from about 0 to about 1,340 a second and stay there. When the entry is kept for a day, they stay at 0.",
    event: { second: 10, label: "All links expire" },
    yTicks: [0, 500, 1000, 1500],
    lines: [
      { label: "Entry ends at expiry", color: RED, values: expiry.endAtExpiry.seconds.postgresReads },
      { label: "Entry kept for a day", color: BLUE, values: expiry.keepForADay.seconds.postgresReads, labelShift: -8 },
    ],
  },
  "redis-emptied": {
    title: "Without a cap, the slowest opens wait 25 seconds",
    subtitle: "p99 wait by second sent, at 20,000 opens a second. Postgres has a quarter of a core.",
    description:
      "After Redis loses its entries, the p99 wait without a cap climbs to about 25 seconds. With four reads at once for each server it stays near 0.1 seconds, and 21% of opens get a 503.",
    event: { second: 10, label: "Redis loses every entry" },
    yTicks: [0, 10, 20, 30],
    unit: " s",
    lines: [
      { label: "No cap, no refusals", color: RED, values: inSeconds(queued!.seconds.p99Ms) },
      { label: "Cap, 21% refused", color: BLUE, values: inSeconds(capped!.seconds.p99Ms), labelShift: -8 },
    ],
  },
};

for (const [name, chart] of Object.entries(charts)) {
  await Bun.write(new URL(`../charts/${name}.svg`, import.meta.url), lineChart(chart));
}
