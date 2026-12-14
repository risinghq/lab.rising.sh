/** Draws a finding from results.json as the SVG that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const cases = results.sittings[0]!.openTransaction;
const asked = cases["200 ms, between two transactions"];

const bar = (label: string, { paid }: { paid: number }) => ({
  label,
  value: paid,
  said: paid.toLocaleString("en"),
});

const svg = barChart({
  title: "A slow card company stops the shop that holds a transaction open",
  subtitle: "Payments that got an answer, when customers press 500 times a second for 15 seconds",
  description:
    "With the call between two transactions, every payment gets its answer. With the call inside one transaction, most get none when the card company takes a second.",
  bars: [
    bar("0.2 s, between two", cases["200 ms, between two transactions"]),
    bar("0.2 s, inside one", cases["200 ms, inside one transaction"]),
    bar("1 s, between two", cases["1000 ms, between two transactions"]),
    bar("1 s, inside one", cases["1000 ms, inside one transaction"]),
  ],
  target: { value: asked.paid + asked.unanswered + asked.errors, label: "all that were asked" },
});

await Bun.write(new URL("../charts/open-transaction.svg", import.meta.url), svg);
