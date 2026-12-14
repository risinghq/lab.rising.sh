/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import { BLUE, lineChart, RED } from "@lab/bench-kit/line-chart";
import results from "../results.json";

const { pushes, lost } = results.sittings[0]!;
const { sortedSet, list } = pushes.redis;

const bar = (label: string, value: number) => ({ label, value, said: value.toLocaleString("en") });

/** One value for each window becomes one value for each second. */
const longestWait = (windows: { p99Ms: number }[]) =>
  windows.flatMap(({ p99Ms }) => Array<number>(lost.windowSeconds).fill(p99Ms / 1000));

const charts = {
  "ids-a-second": barChart({
    title: "Redis is the limit, not the workers",
    subtitle: "Ids added to feed lists in one second, on one Redis",
    description:
      "A sorted set takes about a third of the ids that a plain list takes. More than two workers add nothing.",
    bars: [
      bar("Sorted set, Redis alone", sortedSet.perSecond),
      bar("Plain list, Redis alone", list.perSecond),
      ...Object.entries(pushes.workers).map(([workers, { perSecond }]) =>
        bar(`Plain list, ${workers} ${workers === "1" ? "worker" : "workers"}`, perSecond),
      ),
    ],
    target: { value: 23_000, label: "2 billion a day" },
  }),
  "all-lists-lost": lineChart({
    title: "Every list is lost, and 5,000 people a second open their feed",
    subtitle: "Time until 99 of 100 people get an answer, also when it is \"try again\"",
    description:
      "With every build at once, people wait five to six seconds for most of a minute. With two builds a server, nobody waits longer than about 0.3 seconds. Both are normal again after about a minute.",
    event: { second: lost.lostIn * lost.windowSeconds, label: "lists lost" },
    yTicks: [0, 1, 2, 3, 4, 5, 6, 7],
    unit: " s",
    lines: [
      { label: "every build at once", color: RED, values: longestWait(lost.everyBuildAtOnce), labelShift: -8 },
      { label: "two builds a server", color: BLUE, values: longestWait(lost.fixedNumber), labelShift: 8 },
    ],
  }),
};

for (const [name, svg] of Object.entries(charts)) {
  await Bun.write(new URL(`../charts/${name}.svg`, import.meta.url), svg);
}
