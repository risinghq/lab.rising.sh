/** Draws the findings in results.json as the SVGs the README embeds. */
import { type BarChart, barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

type Storage = keyof (typeof results.sittings)[number]["manyDocuments"];

/**
 * The edits a second that one process kept up with, in the sitting where it managed fewer.
 * Edits and not key presses: an editor with one edit on its way joins the keys that follow,
 * so a slow server can keep up with any number of key presses.
 */
function editsBar(label: string, storage: Storage) {
  const value = Math.min(
    ...results.sittings.map(
      ({ manyDocuments }) =>
        manyDocuments[storage]["48000people"].best?.editsPerSecond ?? 0,
    ),
  );
  return { label, value, said: Math.round(value).toLocaleString("en-US") };
}

const charts: Record<string, BarChart> = {
  "edits-per-second": {
    title: "Edits a second that one server process keeps up with",
    subtitle:
      "48,000 people connected, 99% of edits seen by others inside 200 ms, the lower of two runs.",
    description:
      "Edits a second for one server process, with Postgres in memory and with Postgres on a rented disk that pauses.",
    target: { value: 25_000, label: "50,000 people, one in ten typing" },
    bars: [
      editsBar("Postgres in memory", "memory"),
      editsBar("Postgres on the rented disk", "disk"),
    ],
  },
};

for (const [name, chart] of Object.entries(charts)) {
  await Bun.write(
    new URL(`../charts/${name}.svg`, import.meta.url),
    barChart(chart),
  );
}
