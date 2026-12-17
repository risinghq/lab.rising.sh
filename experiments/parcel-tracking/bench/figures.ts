/** The figures that the README and the lesson quote, from results.json. */

import { table } from "@lab/bench-kit/fill";
import results from "../results.json";

type Sitting = (typeof results.sittings)[0];
const [first, second] = results.sittings as [Sitting, Sitting];
const { ingest, readers, tell } = first;
const count = (value: number) => value.toLocaleString("en");
const ms = (value: number) => `${count(value)} ms`;
const seconds = (value: number) => `${count(Math.round(value / 100) / 10)} s`;
const percent = (part: number, whole: number) => `${Math.round((part / whole) * 1000) / 10}%`;
const fewer = (part: number, whole: number) => `${Math.round((1 - part / whole) * 100)}%`;

export const files = ["README.md", "../../skills/system-design/references/lessons/parcel-tracking.md"];

const METHODS = {
  oneRow: "One row, the last scan to arrive wins",
  everyScan: "Every scan as it arrives",
  everyScanOnce: "Every scan once, the newest scan wins",
  withAnswer: "Every scan once, and the page kept ready",
} as const;
type Method = keyof typeof METHODS;
const worst = (sitting: Sitting, method: Method) => Math.max(...sitting.ingest.methods[method].wrong);
const copies = (method: Method) => {
  const kept = ingest.methods[method];
  return method === "oneRow" ? "no history" : count("copies" in kept ? kept.copies : 0);
};

const PATHS = { history: "Every scan of the parcel", answer: "The ready row" } as const;
const pass = (sitting: Sitting, path: keyof typeof PATHS, number: number) =>
  sitting.readers.passes.find((one) => one.path === path && one.pass === number)!.result;
const errors = (statuses: Record<string, number>, good: string) =>
  count(Object.entries(statuses).reduce((sum, [status, n]) => sum + (status === good ? 0 : n), 0));
const cores = (result: ReturnType<typeof pass>) => Math.round((result.cores.app + result.cores.postgres) * 100) / 100;
const warmHistory = pass(first, "history", 2);
const warmAnswer = pass(first, "answer", 2);

const MODES = { inline: "Send it during the scan", outbox: "Write it to an outbox" } as const;

export const figures = {
  machine: `${results.machine.cpu}, ${results.machine.cpus} cores and ${results.machine.memoryGb} GB of memory`,
  sittings: String(results.sittings.length),

  "ingest.days": count(results.replay.days),
  "ingest.parcels": count(ingest.parcels),
  "ingest.scans": count(ingest.scans),
  "ingest.uploads": count(ingest.uploads),
  "ingest.held": count(ingest.held),
  "ingest.sentAgain": count(ingest.sentAgain),
  "ingest.checks": count(results.replay.checks),
  "ingest.table": table(
    ["How scans are kept", "Parcels wrong at the worst check", "Copies of a scan", "Scans a second", "Upload p99", "Megabytes"],
    (Object.keys(METHODS) as Method[]).map((method) => {
      const kept = ingest.methods[method];
      return [METHODS[method], count(worst(first, method)), copies(method), count(kept.scansPerSecond), ms(kept.uploadMs.p99), count(kept.megabytes)];
    }),
  ),
  "ingest.oneRowWrong": count(worst(first, "oneRow")),
  "ingest.oneRowShare": percent(worst(first, "oneRow"), ingest.parcels),
  "ingest.oneRowWrongSecond": count(worst(second, "oneRow")),
  "ingest.everyScanWrong": count(worst(first, "everyScan")),
  "ingest.copies": count(ingest.methods.everyScan.copies),
  "ingest.onceWrong": count(Math.max(worst(first, "everyScanOnce"), worst(second, "everyScanOnce"))),
  "ingest.answerWrong": count(Math.max(worst(first, "withAnswer"), worst(second, "withAnswer"))),
  "ingest.badAnswers": count(ingest.methods.withAnswer.badAnswers),
  "ingest.everyScanSpeed": count(ingest.methods.everyScan.scansPerSecond),
  "ingest.onceSpeed": count(ingest.methods.everyScanOnce.scansPerSecond),
  "ingest.answerSpeed": count(ingest.methods.withAnswer.scansPerSecond),
  "ingest.onceMegabytes": count(ingest.methods.everyScanOnce.megabytes),
  "ingest.answerMegabytes": count(ingest.methods.withAnswer.megabytes),

  "read.parcels": count(readers.parcels),
  "read.perSecond": count(results.reads.perSecond),
  "read.seconds": count(results.reads.seconds),
  "read.table": table(
    ["Page reads", "Pass", "p50", "p99", "Cores", "Errors"],
    readers.passes.map(({ path, pass, result }) => [
      PATHS[path as keyof typeof PATHS],
      String(pass),
      ms(result.latencyMs.p50),
      ms(result.latencyMs.p99),
      String(cores(result)),
      errors(result.statuses, "200"),
    ]),
  ),
  "read.historyMb": count(readers.megabytes.everyScan),
  "read.readyMb": count(readers.megabytes.ready),
  "read.memoryGb": count(results.machine.memoryGb),
  "read.historyP99": ms(warmHistory.latencyMs.p99),
  "read.answerP99": ms(warmAnswer.latencyMs.p99),
  "read.historyCores": String(cores(warmHistory)),
  "read.answerCores": String(cores(warmAnswer)),
  "read.coresSaved": fewer(cores(warmAnswer), cores(warmHistory)),
  "read.historyP99Second": ms(pass(second, "history", 2).latencyMs.p99),
  "read.answerP99Second": ms(pass(second, "answer", 2).latencyMs.p99),

  "tell.perSecond": count(results.tell.perSecond),
  "tell.seconds": count(results.tell.seconds),
  "tell.outageSeconds": count(results.tell.outage.seconds),
  "tell.timeoutMs": ms(results.tell.timeoutMs),
  "tell.table": table(
    ["How the message goes", "Messages lost", "Scan p99", "Longest delay of a message", "Sent twice", "Errors"],
    (Object.keys(MODES) as (keyof typeof MODES)[]).map((mode) => {
      const run = tell[mode];
      return [MODES[mode], count(run.lost), ms(run.scanMs.p99), seconds(run.pushDelayMs.max), count(run.duplicates), errors(run.statuses, "204")];
    }),
  ),
  "tell.inlineLost": count(tell.inline.lost),
  "tell.inlineLostSecond": count(second.tell.inline.lost),
  "tell.inlineP99": ms(tell.inline.scanMs.p99),
  "tell.outboxLost": count(Math.max(tell.outbox.lost, second.tell.outbox.lost)),
  "tell.outboxP99": ms(tell.outbox.scanMs.p99),
  "tell.outboxMax": seconds(tell.outbox.pushDelayMs.max),
  "tell.outboxDuplicates": count(Math.max(tell.outbox.duplicates, second.tell.outbox.duplicates)),
};
