/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const { fanout, sample, slow } = sitting;
const viewers = results.viewers.toLocaleString("en");
const cores = (value: number) => `${value.toFixed(2)} cores`;

const busy = Object.entries(fanout).flatMap(([perSecond, run]) => [
  {
    label: `${perSecond} a second, each line`,
    value: run.eachLine.cores.servers,
    said: cores(run.eachLine.cores.servers),
  },
  {
    label: `${perSecond} a second, bundled`,
    value: run.bundled.cores.servers,
    said: cores(run.bundled.cores.servers),
  },
]);
const fan = barChart({
  title: "One frame each half second keeps the server cost flat",
  subtitle: `Server processor time while ${viewers} viewers watch, by lines a second`,
  description:
    "Sent one line at a time, the cost grows with the lines, since every line is a write to every viewer. Bundled, every viewer gets two frames a second however busy the chat is.",
  bars: busy,
});

const kb = (value: number) => `${Math.round(value).toLocaleString("en")} KB a second`;
const sampled = barChart({
  title: "A sample of the chat costs a fraction of all of it",
  subtitle: "What each viewer receives from a chat of 1,500 lines a second",
  description:
    "Nobody reads 1,500 lines a second. A viewer who gets a sample of 10 a second gets a readable chat for a small part of the bytes.",
  bars: Object.entries(sample).map(([kept, run]) => ({
    label: kept === "all" ? "every line" : `${kept} a second`,
    value: run.perViewerEachSecond.kb,
    said: kb(run.perViewerEachSecond.kb),
  })),
});

const mb = (value: number) => `${Math.round(value).toLocaleString("en")} MB`;
const held = barChart({
  title: "A viewer who takes nothing grows the server until it is cut off",
  subtitle: "Server memory added by 200 viewers who read nothing, by what the server does with them",
  description:
    "Kept, every line waits in memory for them. Skipped, the server sends them nothing more until they catch up, though their buffer is already full. Cut off, they cost nothing.",
  bars: Object.entries(slow).map(([way, run]) => ({
    label: { keep: "keep sending", skip: "skip their frames", cut: "close them" }[way] ?? way,
    value: run.serverGrowthMb,
    said: mb(run.serverGrowthMb),
  })),
});

await Bun.write(new URL("../charts/fanout.svg", import.meta.url), fan);
await Bun.write(new URL("../charts/sample.svg", import.meta.url), sampled);
await Bun.write(new URL("../charts/slow.svg", import.meta.url), held);
