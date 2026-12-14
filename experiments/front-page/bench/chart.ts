/** Draws the findings in results.json as the SVGs the README embeds. */
import { type BarChart, barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";
import { peopleOnline } from "./traffic";

type Step = keyof (typeof results.sittings)[number]["steps"];

const thousands = (count: number) => Math.round(count).toLocaleString("en-US");

/** The people a step served in the sitting where it served fewer. */
function peopleServed(step: Step): number {
  const rates = results.sittings.map(
    ({ steps }) => steps[step].best?.perSecond ?? 0,
  );
  return peopleOnline(Math.min(...rates));
}

function servedBar(label: string, step: Step) {
  const people = peopleServed(step);
  const said =
    people >= 1e6
      ? `${(people / 1e6).toFixed(1)} million`
      : thousands(Number(people.toPrecision(2)));
  return { label, value: people, said };
}

const charts: Record<string, BarChart> = {
  "people-served": {
    title: "Keeping the page for one second passes a million people",
    subtitle:
      "People online that one server carries, in the lower of two runs. Each step adds one change.",
    description:
      "Only the last step, which keeps finished pages for one second, passes the line at one million people.",
    target: { value: 1e6, label: "1 million people" },
    bars: [
      servedBar("Count likes on every page", "counted"),
      servedBar("Keep a total on the post", "counter"),
      servedBar("Store likes in groups", "batched"),
      servedBar("Compress faster", "fastGzip"),
      servedBar("Keep pages for 1 second", "kept"),
    ],
  },
};

for (const [name, chart] of Object.entries(charts)) {
  await Bun.write(
    new URL(`../charts/${name}.svg`, import.meta.url),
    barChart(chart),
  );
}
