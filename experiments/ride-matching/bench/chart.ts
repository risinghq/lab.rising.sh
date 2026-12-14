/** Draws a finding from results.json as the SVG that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const ways = results.sittings[0]!.concert["about as many drivers as riders"];

const bar = (label: string, { meanWait }: { meanWait: number }) => ({
  label,
  value: meanWait,
  said: `${(meanWait / 60).toFixed(1)} min`,
});

const svg = barChart({
  title: "Matching in groups halves the wait, unless the oldest always goes first",
  subtitle: "Mean time until the car arrives, with about as many drivers as riders",
  description:
    "Giving each rider the nearest driver at once makes people wait about twice as long as planning all riders together every two seconds. Serving the longest wait first loses most of the gain.",
  bars: [
    bar("At once, the nearest", ways["each rider at once, the nearest"]),
    bar("Every 2 s, together", ways["each 2 s, least in total"]),
    bar("Every 10 s, together", ways["each 10 s, least in total"]),
    bar("Every 2 s, oldest first", ways["each 2 s, the longest waiting, then least in total"]),
  ],
});

await Bun.write(new URL("../charts/matched-together.svg", import.meta.url), svg);
