/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const ms = (n: number) => `${n < 1 ? n.toFixed(2) : Math.round(n).toLocaleString("en")} ms`;
const perSecond = (n: number) => `${Math.round(n).toLocaleString("en")}/s`;

/** The question's traffic: 30 million searches a day, three times the mean at the busiest hour. */
const SEARCHES_A_DAY = 30e6;
const busiest = Math.round(((SEARCHES_A_DAY * sitting.typing.letters.meanLettersTyped) / 86_400) * 3);

const beginnings = sitting.lookup.beginnings;
const shown = ["busiest of 1", "busiest of 2", "busiest of 3", "ca"] as const;
const lookup = barChart({
  title: "Sorting the matches on every key takes milliseconds, a stored list well under one",
  subtitle: "The time to list the five most looked-for searches for one beginning",
  description:
    "Postgres finds every search that starts with the letters typed and sorts them by count, which took 8 to 33 ms for short beginnings. The list made the night before is one row, read in about 0.15 ms.",
  bars: [
    ...shown.map((key) => ({
      label: `Sorted live, "${beginnings[key].prefix}"`,
      value: beginnings[key].liveMs,
      said: ms(beginnings[key].liveMs),
    })),
    ...shown.map((key) => ({
      label: `Stored list, "${beginnings[key].prefix}"`,
      value: beginnings[key].storedMs,
      said: ms(beginnings[key].storedMs),
    })),
  ],
});

const serve = sitting.serve;
const capacity = barChart({
  title: `Stored lists answer ${Math.round(serve.stored.perSecond / serve.live.perSecond)} times as many as sorting live`,
  subtitle: `Answers a second from one Postgres on ${serve.stored.postgresCpus} cores, ${serve.stored.connections} connections asking`,
  description: `Sorting live used all ${serve.stored.postgresCpus} cores and answered under a thousand a second, below the busiest hour of 30 million searches a day. Stored lists answered tens of thousands on three cores.`,
  target: { value: busiest, label: "busiest hour" },
  bars: [
    { label: "Stored lists", value: serve.stored.perSecond, said: perSecond(serve.stored.perSecond) },
    { label: "Sorted live", value: serve.live.perSecond, said: perSecond(serve.live.perSecond) },
  ],
});

const usual = sitting.typing.requests.find((r) => r.typistMs === 240)!;
const requests = barChart({
  title: "A short wait barely helps, a pause of 200 ms or more does",
  subtitle: "Requests for one search, typed with a mean of 240 ms between keys",
  description:
    "The box asks after a key only when no other key follows within the wait. With no wait it asks on every letter. A wait of 100 ms is shorter than most pauses between keys, so it saves little.",
  bars: Object.entries(usual.perSearch).map(([wait, sent]) => ({ label: wait, value: sent, said: sent.toFixed(1) })),
});

await Bun.write(new URL("../charts/lookup.svg", import.meta.url), lookup);
await Bun.write(new URL("../charts/capacity.svg", import.meta.url), capacity);
await Bun.write(new URL("../charts/requests.svg", import.meta.url), requests);
