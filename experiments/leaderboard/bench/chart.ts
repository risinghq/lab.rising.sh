/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const ms = (n: number) => `${n < 1 ? n.toFixed(2) : Math.round(n).toLocaleString("en")} ms`;
const perSecond = (n: number) => `${Math.round(n).toLocaleString("en")}/s`;

const places = sitting.count.places;
const count = barChart({
  title: "A database counts every player above you, a sorted set does not",
  subtitle: `The time to find one player's place among ${(results.players / 1e6).toFixed(0)} million`,
  description:
    "Postgres answers in a fraction of a millisecond near the top, and in over a second for a player in the middle, because it reads one index entry for each player above. A Redis sorted set answers every place in about 0.03 ms.",
  bars: [
    ...(["10th", "1,000th", "top 1%", "middle", "last"] as const).map((place) => ({
      label: `Postgres, ${place}`,
      value: places[place].postgresMs,
      said: ms(places[place].postgresMs),
    })),
    { label: "Redis, middle", value: places.middle.redisMs, said: ms(places.middle.redisMs) },
  ],
});

const traffic = sitting.traffic;
const needed = traffic["2000 matches a second"].perSecond;
const capacity = barChart({
  title: "One Redis core answers many times the traffic of 2,000 matches a second",
  subtitle: "Requests answered each second by one Redis core, with every connection busy",
  description:
    "At 2,000 matches a second, ten players each record a score and ask their place, and one match in ten asks for the top ten. One Redis core answers several times that mix.",
  target: { value: needed, label: "2,000 matches a second" },
  bars: (
    [
      ["ranks, as fast as they come", "places only"],
      ["updates, as fast as they come", "scores only"],
      ["a busy evening, as fast as it comes", "the evening mix"],
    ] as const
  ).map(([key, label]) => ({ label, value: traffic[key].perSecond, said: perSecond(traffic[key].perSecond) })),
});

await Bun.write(new URL("../charts/count.svg", import.meta.url), count);
await Bun.write(new URL("../charts/capacity.svg", import.meta.url), capacity);
