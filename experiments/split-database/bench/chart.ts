/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const perSecond = (n: number) => `${Math.round(n).toLocaleString("en")}/s`;

const capacity = (shards: "1" | "2" | "4", kind: "idKnown" | "idAsked") => {
  const by: Record<string, { perSecond: number }> = sitting.scatter[shards].capacity[kind].by;
  return by[`any/${kind}`]!.perSecond;
};

const scatter = barChart({
  title: "An id that names no shard gains nothing from more shards",
  subtitle: "Tasks found by id each second, with every connection busy",
  description:
    "When the id says which shard holds the task, four shards find 3.6 times as many as one. When it does not, every shard answers every ask, and four shards find fewer than one.",
  bars: (["1", "2", "4"] as const).flatMap((shards) =>
    (["idKnown", "idAsked"] as const).map((kind) => {
      const value = capacity(shards, kind);
      const label = `${shards} shard${shards === "1" ? "" : "s"}, ${kind === "idKnown" ? "shard known" : "every shard"}`;
      return { label, value, said: perSecond(value) };
    }),
  ),
});

const orders = [
  ["switchFirst", "switch, then copy"],
  ["copyFirst", "copy, then switch"],
  ["replicated", "replicate, pause, switch"],
] as const;

const move = barChart({
  title: "Only the order that pauses writes moves a company without a wrong answer",
  subtitle: "Writes lost and short lists, while one part moves under 1,500 requests a second",
  description:
    "Switching first answers lists from a shard that does not have the rows yet. Copying first loses the writes made during the copy. Replicating, then pausing writes until the new shard has caught up, does neither.",
  bars: orders.flatMap(([key, label]) => {
    const { lostWrites, shortReads } = sitting.move[key];
    return [
      { label: `${label}: lost`, value: lostWrites, said: lostWrites.toLocaleString("en") },
      { label: `${label}: short`, value: shortReads, said: shortReads.toLocaleString("en") },
    ];
  }),
});

await Bun.write(new URL("../charts/scatter.svg", import.meta.url), scatter);
await Bun.write(new URL("../charts/move.svg", import.meta.url), move);
