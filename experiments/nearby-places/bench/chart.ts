/** Draws the findings in results.json as the SVGs the README embeds. */
import { type BarChart, barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

type Design = keyof (typeof results.sittings)[number]["capacities"];

/** The searches a second that a design answered in the sitting where it answered fewer. */
function searchesBar(label: string, design: Design) {
  const value = Math.min(
    ...results.sittings.map(
      ({ capacities }) => capacities[design].best?.perSecond ?? 0,
    ),
  );
  return { label, value, said: Math.round(value).toLocaleString("en-US") };
}

const charts: Record<string, BarChart> = {
  "searches-per-second": {
    title: "Searches a second that one machine answers",
    subtitle:
      "With 99% of the answers inside 200 ms. PostGIS held 90 million places, the index 200 million.",
    description:
      "Searches a second for PostGIS in two forms, and for the index with every cell read or the nearest cell first.",
    target: { value: 20_000, label: "20,000 at peak" },
    bars: [
      searchesBar("PostGIS, sort by distance", "postgisSorted"),
      searchesBar("PostGIS, in index order", "postgisIndexOrder"),
      searchesBar("Index, every cell", "everyCellGrown"),
      searchesBar("Index, nearest first", "indexGrown"),
    ],
  },
};

for (const [name, chart] of Object.entries(charts)) {
  await Bun.write(
    new URL(`../charts/${name}.svg`, import.meta.url),
    barChart(chart),
  );
}
