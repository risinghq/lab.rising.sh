/** Draws the findings from results.json as the SVGs that the README embeds. */
import { barChart } from "@lab/bench-kit/bar-chart";
import { BLUE, lineChart, RED } from "@lab/bench-kit/line-chart";
import results from "../results.json";

const { starts, openTransaction } = results.sittings[0]!;
const NEEDED = 2000;

const charts = {
  "jobs-in-a-transaction": barChart({
    title: "Starting many jobs in one transaction is what makes it fast",
    subtitle: `Jobs a second that became runs, with ${(results.jobs / 1e6).toLocaleString("en")} million jobs in the table.`,
    description: Object.entries(starts)
      .map(([name, { perSecond }]) => `${name}: ${perSecond.toLocaleString("en")} a second.`)
      .join(" "),
    bars: Object.entries(starts).map(([label, { perSecond }]) => ({
      label: label.replace("schedulers that wait", "that wait").replace("1000", "1,000"),
      value: perSecond,
      said: perSecond.toLocaleString("en"),
    })),
    target: { value: NEEDED, label: "2,000 fall due" },
  }),
  "open-transaction": lineChart({
    title: "One forgotten transaction slows the search for due jobs",
    subtitle: `Median time to start ${openTransaction.batch} jobs, for each second. Another program reads with one transaction open.`,
    description: `With the transaction open, the time climbs from ${openTransaction.withReader.medianMs[0]} ms to ${openTransaction.withReader.medianMs[openTransaction.endsAt - 1]} ms, and falls back when it ends at second ${openTransaction.endsAt}.`,
    event: { second: openTransaction.endsAt, label: "The transaction ends" },
    yTicks: [0, 30, 60, 90, 120],
    unit: " ms",
    lines: [
      { label: "Transaction open", color: RED, values: openTransaction.withReader.medianMs, labelShift: 8 },
      { label: "No such reader", color: BLUE, values: openTransaction.alone.medianMs, labelShift: -8 },
    ],
  }),
};

for (const [name, svg] of Object.entries(charts)) {
  await Bun.write(new URL(`../charts/${name}.svg`, import.meta.url), svg);
}
