import { unpack } from "../../src/gorilla";
import { Rollup, type Hour } from "../../src/rollup";
import type { Lab, Series } from "../lab";
import { TRIES, YEAR_POINTS } from "../settings";
import { pack, round } from "./volume";

/** A peak this high, in an hour whose mean stays under HIDDEN_MEAN, is one the mean hides. */
const PEAK = 90;
const HIDDEN_MEAN = 50;
/** An hour with fewer readings than this says too little to count. */
const FULL_HOUR = 10;

/**
 * A year's chart drawn from every raw point, against one drawn from hourly roll-ups. The year
 * is one real machine's eight days of processor readings, repeated, at a reading every 10 s.
 */
export async function year(lab: Lab) {
  const cpu = (await lab.machines()).filter((s) => s.metric === "cpu");
  const source = cpu.reduce((a, b) => (b.times.length > a.times.length ? b : a));
  const times = Array.from({ length: YEAR_POINTS }, (_, i) => i * 10);
  const values = times.map((_, i) => source.values[i % source.values.length]!);
  const blocks = pack({ times, values });
  const rollup = new Rollup();
  times.forEach((time, i) => rollup.add(time, values[i]!));
  const hours = [...rollup.hours.values()];

  const fromPoints = median(() => {
    const chart = new Rollup();
    for (const block of blocks) unpack(block, (time, value) => chart.add(time, value));
    return chart.hours.size;
  });
  const fromHours = median(() => {
    const mean = new Float64Array(hours.length);
    const peak = new Float64Array(hours.length);
    hours.forEach((hour, i) => ((mean[i] = hour.sum / hour.count), (peak[i] = hour.max)));
    return mean.length;
  });
  return {
    points: YEAR_POINTS,
    hours: hours.length,
    pointBytes: blocks.reduce((total, block) => total + block.bytes.length, 0),
    hourBytes: hours.length * 4 * 8,
    fromPointsMs: fromPoints,
    fromHoursMs: fromHours,
    hidden: hiddenPeaks(cpu),
    machine: oneMachine(cpu.reduce((a, b) => (hiddenPeaks([b]).hiddenByMean > hiddenPeaks([a]).hiddenByMean ? b : a))),
  };
}

/** Real hours whose processor peak the hourly mean would hide. */
function hiddenPeaks(cpu: Series[]) {
  let hours = 0;
  let peaks = 0;
  let hidden = 0;
  for (const series of cpu) {
    for (const hour of hoursOf(series)) {
      if (hour.count < FULL_HOUR) continue;
      hours++;
      if (hour.max < PEAK) continue;
      peaks++;
      if (hour.sum / hour.count < HIDDEN_MEAN) hidden++;
    }
  }
  return { hours, peak: PEAK, mean: HIDDEN_MEAN, hoursWithPeak: peaks, hiddenByMean: hidden };
}

/** One machine's hourly mean and peak, for the chart: the machine whose mean hides the most peaks. */
function oneMachine(series: Series) {
  const hours = [...hoursOf(series)];
  return {
    id: series.machine,
    mean: hours.map((h) => round(h.sum / h.count)),
    max: hours.map((h) => h.max),
  };
}

function hoursOf(series: Series): Iterable<Hour> {
  const rollup = new Rollup();
  series.times.forEach((time, i) => rollup.add(time, series.values[i]!));
  return rollup.hours.values();
}

function median(work: () => number): number {
  const times: number[] = [];
  for (let i = 0; i < TRIES; i++) {
    const started = performance.now();
    if (!work()) throw new Error("the work gave nothing");
    times.push(performance.now() - started);
  }
  times.sort((a, b) => a - b);
  return round(times[Math.floor(TRIES / 2)]!);
}
