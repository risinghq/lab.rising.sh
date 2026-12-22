/** The figures that the README and the lesson quote, from results.json. */

import { table } from "@lab/bench-kit/fill";
import results from "../results.json";

const [first, second] = results.sittings as [(typeof results.sittings)[0], (typeof results.sittings)[0]];
const { upload, convert, abr, views } = first;
const count = (value: number) => value.toLocaleString("en");
const s = (value: number) => `${count(value)} s`;
const mb = (bytes: number) => `${count(Math.round(bytes / 2 ** 20))} MB`;
const kbps = (value: number) => `${count(value)} kbit/s`;
const percent = (part: number, whole: number) => {
  const change = Math.round(((part - whole) / whole) * 1000) / 10;
  return change > 0 ? `+${change}%` : change < 0 ? `−${-change}%` : "0%";
};

export const files = ["README.md", "../../skills/system-design/references/lessons/video.md"];

type Upload = (typeof upload.ways)["whole"];
const ways = Object.entries(upload.ways) as [string, Upload][];
const wayName = (way: string) => (way === "whole" ? "One request" : `Parts of ${way.replace("MB", " MB")}`);
const median = (values: number[]) => values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
const medianSeconds = (runs: Upload) => median(runs.map((run) => run.seconds));
const slowestSeconds = (runs: Upload) => Math.max(...runs.map((run) => run.seconds));
const meanResent = (runs: Upload) => runs.reduce((sum, run) => sum + run.resentBytes, 0) / runs.length;
const finished = (runs: Upload) => `${runs.filter((run) => run.finished).length} of ${runs.length}`;

const pieces = Object.entries(convert.pieces) as [string, (typeof convert.pieces)["4s"]][];
const pieceName = (length: string) => `Pieces of ${length.replace("s", " s")}`;
const fourSeconds = convert.pieces["4s"];

const RULES = {
  top: "Always the best picture",
  lowest: "Always the smallest",
  throughput: "By the speed of the last pieces",
  buffer: "By the seconds in the buffer",
} as const;
const rules = Object.entries(RULES).map(([rule, name]) => [name, abr.rules[rule as keyof typeof RULES]] as const);
const { top, lowest, throughput, buffer } = abr.rules;
const slowTrips = abr.trips.filter((trip) => trip.meanKbps < lowest.meanKbps).length;
const tripKbps = abr.trips.map((trip) => trip.meanKbps).toSorted((a, b) => a - b);
const medianTripKbps = tripKbps[Math.floor(tripKbps.length / 2)]!;

const WAYS = { row: "One row", slots: `${views.slots} rows, one at random`, log: "A log, added up every few seconds" } as const;

export const figures = {
  machine: `${results.machine.cpu}, ${results.machine.cpus} cores and ${results.machine.memoryGb} GB of memory`,

  "upload.mb": count(Math.round(upload.bytes / 2 ** 20)),
  "upload.linkMbit": String(upload.linkMbit),
  "upload.dropSeconds": String(upload.dropSeconds),
  "upload.rttMs": String(upload.rttMs),
  "upload.seeds": String(upload.ways.whole.length),
  "upload.lineSeconds": s(Math.round((upload.bytes * 8) / (upload.linkMbit * 1e6))),
  "upload.table": table(
    ["Way", "Finished", "Median time", "Slowest", "Sent again, on average"],
    ways.map(([way, runs]) => [wayName(way), finished(runs), s(medianSeconds(runs)), s(slowestSeconds(runs)), mb(meanResent(runs))]),
  ),
  "upload.wholeMedian": s(medianSeconds(upload.ways.whole)),
  "upload.wholeSlowest": s(slowestSeconds(upload.ways.whole)),
  "upload.wholeResent": mb(meanResent(upload.ways.whole)),
  "upload.oneMedian": s(medianSeconds(upload.ways["1MB"])),
  "upload.oneRequests": count(upload.ways["1MB"][0]!.requests),
  "upload.eightMedian": s(medianSeconds(upload.ways["8MB"])),
  "upload.eightSlowest": s(slowestSeconds(upload.ways["8MB"])),
  "upload.eightResent": mb(meanResent(upload.ways["8MB"])),
  "upload.bigMedian": s(medianSeconds(upload.ways["64MB"])),
  "upload.bigSlowest": s(slowestSeconds(upload.ways["64MB"])),
  "upload.bigResent":mb(meanResent(upload.ways["64MB"])),

  "convert.filmSeconds": count(convert.filmSeconds),
  "convert.cores": String(convert.cores),
  "convert.wholeSeconds": s(convert.whole.seconds),
  "convert.fourSeconds": s(fourSeconds.seconds),
  "convert.fourSlowest": s(fourSeconds.slowestPieceSeconds),
  "convert.cpus": String(results.machine.cpus),
  "convert.wholeCpus": count(Math.round(convert.whole.cpuSeconds / convert.whole.seconds)),
  "convert.fourCpus": count(Math.round(fourSeconds.cpuSeconds / fourSeconds.seconds)),
  "convert.twoBytes": percent(convert.pieces["2s"].bytes, convert.whole.bytes),
  "convert.secondWhole": s(second.convert.whole.seconds),
  "convert.table": table(
    ["Way", "Time on this machine", "Slowest piece", "Bytes"],
    [
      ["The whole film", s(convert.whole.seconds), "", `${count(convert.whole.bytes)}`],
      ...pieces.map(([length, run]) => [
        `${pieceName(length)} (${run.count})`,
        s(run.seconds),
        s(run.slowestPieceSeconds),
        `${count(run.bytes)} (${percent(run.bytes, convert.whole.bytes)})`,
      ]),
    ],
  ),

  "abr.trips": String(abr.trips.length),
  "abr.table": table(
    ["Rule", "Trips with a pause", "Gave up", "Mean pause", "Mean picture"],
    rules.map(([name, run]) => [name, String(run.tripsWithStalls), String(run.tripsLeft), s(run.meanStallSeconds), kbps(run.meanKbps)]),
  ),
  "abr.topLeft": String(top.tripsLeft),
  "abr.topWatched": s(Math.round(top.meanWatchedSeconds)),
  "abr.lowestPaused": String(lowest.tripsWithStalls),
  "abr.lowestKbps": kbps(lowest.meanKbps),
  "abr.medianTripKbps": kbps(medianTripKbps),
  "abr.topPieceSeconds": s(Math.round((top.meanKbps * results.pieceSeconds) / medianTripKbps)),
  "abr.slowTrips": String(slowTrips),
  "abr.throughputPaused": String(throughput.tripsWithStalls),
  "abr.throughputKbps": kbps(throughput.meanKbps),
  "abr.bufferPaused": String(buffer.tripsWithStalls),
  "abr.bufferKbps": kbps(buffer.meanKbps),
  "abr.bufferSwitches": count(Math.round(buffer.meanSwitches)),
  "abr.throughputSwitches": count(Math.round(throughput.meanSwitches)),

  "views.clients": String(views.clients),
  "views.seconds": String(views.seconds),
  "views.table": table(
    ["Way", "Views a second", "Median wait", "Slowest 1 in 100"],
    Object.entries(WAYS).map(([way, name]) => {
      const run = views.ways[way as keyof typeof WAYS];
      return [name, count(run.perSecond), `${run.p50Ms} ms`, `${run.p99Ms} ms`];
    }),
  ),
  "views.rowPerSecond": count(views.ways.row.perSecond),
  "views.logPerSecond": count(views.ways.log.perSecond),
  "views.rollSeconds": String(views.rollSeconds),
  "views.slowestRollMs": `${count(Math.round(views.ways.log.slowestRollMs))} ms`,
};
