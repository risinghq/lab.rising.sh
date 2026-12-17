/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const { convert, abr, upload, views } = results.sittings[0]!;
const count = (value: number) => value.toLocaleString("en");
const mb = (bytes: number) => Math.round(bytes / 2 ** 20);

const ways = Object.entries(upload.ways) as [string, { finished: boolean; seconds: number }[]][];
const median = (runs: { seconds: number }[]) => runs.map((run) => run.seconds).toSorted((a, b) => a - b)[Math.floor(runs.length / 2)]!;
const uploaded = barChart({
  title: "Parts keep an upload steady on a link that drops",
  subtitle: `Median seconds of ${upload.ways.whole.length} uploads of a ${count(mb(upload.bytes))} MB film over ${upload.linkMbit} Mbit/s that drops about every ${upload.dropSeconds} s`,
  description:
    "A whole-file upload starts again from the first byte after each drop. In parts, only the part that was cut is sent again, but each part waits a round trip for its answer.",
  bars: ways.map(([way, runs]) => ({
    label: way === "whole" ? "the whole file" : `parts of ${way.replace("MB", " MB")}`,
    value: median(runs),
    said: `${count(median(runs))} s, slowest ${count(Math.max(...runs.map((run) => run.seconds)))} s`,
  })),
});

const pieces = Object.entries(convert.pieces) as [string, { seconds: number; slowestPieceSeconds: number }][];
const converted = barChart({
  title: "Pieces convert in parallel",
  subtitle: `Seconds to convert ${count(convert.filmSeconds)} s of film, as one file or in pieces on ${convert.cores} cores`,
  description:
    "One encode of the whole film keeps about half the processors busy. Cut into pieces, every core takes the next piece, and the film is done when the last piece is.",
  bars: [
    { label: "the whole film", value: convert.whole.seconds, said: `${convert.whole.seconds} s` },
    ...pieces.map(([length, run]) => ({
      label: `pieces of ${length.replace("s", " s")}`,
      value: run.seconds,
      said: `${run.seconds} s`,
    })),
  ],
});

const RULES = {
  top: "always the best picture",
  lowest: "always the smallest",
  throughput: "by the speed just seen",
  buffer: "by the seconds waiting to play",
} as const;
const played = barChart({
  title: "Asking for the best picture every time stalls the film",
  subtitle: `Mean seconds of pause per trip, over ${results.trips} real 3G trips`,
  description:
    "Always the best picture pauses for most of each trip. Picking by the speed of the last pieces pauses about as long as always the smallest. Picking by the buffer pauses longer, because it asks for the best size once 25 seconds wait to play.",
  bars: Object.entries(RULES).map(([rule, label]) => {
    const run = abr.rules[rule as keyof typeof RULES];
    return { label, value: run.meanStallSeconds, said: `${run.meanStallSeconds} s` };
  }),
});

const WAYS = { row: "one row for the video", slots: `${views.slots} rows, one picked at random`, log: "a log added up every few seconds" } as const;
const counted = barChart({
  title: "A popular video's count needs more than one row",
  subtitle: `Views counted a second by ${views.clients} clients for ${views.seconds} s`,
  description:
    "Every view of one video locks the same row, so they wait in line. Spread over many rows, or written to a log, they do not.",
  bars: Object.entries(WAYS).map(([way, label]) => {
    const run = views.ways[way as keyof typeof WAYS];
    return { label, value: run.perSecond, said: `${count(run.perSecond)} a second` };
  }),
});

await Bun.write(new URL("../charts/upload.svg", import.meta.url), uploaded);
await Bun.write(new URL("../charts/convert.svg", import.meta.url), converted);
await Bun.write(new URL("../charts/abr.svg", import.meta.url), played);
await Bun.write(new URL("../charts/views.svg", import.meta.url), counted);
