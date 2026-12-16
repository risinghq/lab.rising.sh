/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import { BLUE, RED, lineChart } from "@lab/bench-kit/line-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const bytes = (n: number) => `${n.toFixed(n < 10 ? 2 : 0)} B`;
const percent = (n: number) => `${Math.round(n * 100)}%`;

const volume = sitting.volume;
const size = barChart({
  title: "Packing each reading against the last one shrinks it about sixfold",
  subtitle: `Bytes for one reading, over ${volume.points.toLocaleString("en")} real machine readings`,
  description: `A time and a value take 16 bytes as plain numbers. Gzip brings them to ${bytes(volume.gzipBytesPerPoint)}. Storing each time as the change in the gap and each value as the bits that differ from the last one brings them to ${bytes(volume.gorillaBytesPerPoint)}.`,
  bars: [
    { label: "plain numbers", value: 16, said: bytes(16) },
    { label: "gzip", value: volume.gzipBytesPerPoint, said: bytes(volume.gzipBytesPerPoint) },
    { label: "gap and bit changes", value: volume.gorillaBytesPerPoint, said: bytes(volume.gorillaBytesPerPoint) },
  ],
});

const p99 = sitting.p99;
const ways = barChart({
  title: "Only bucket counts give the right p99 across pods",
  subtitle: `Share of ${p99.services} services whose answer lands within ${percent(p99.close)} of the true p99`,
  description:
    "Each pod reports its own p99. The mean of those numbers and the highest of them both miss the p99 of all calls. Adding every pod's bucket counts and reading the p99 from the sum lands close for every service.",
  bars: [
    { label: "mean of pod p99s", value: p99.ways.mean.close, said: percent(p99.ways.mean.close) },
    { label: "highest pod p99", value: p99.ways.highest.close, said: percent(p99.ways.highest.close) },
    { label: "added bucket counts", value: p99.ways.counts.close, said: percent(p99.ways.counts.close) },
  ],
});

const machine = sitting.year.machine;
const hidden = lineChart({
  title: "The hourly mean hides the peaks",
  subtitle: "One machine's processor use, each hour's mean and its highest reading",
  description:
    "The mean stays low while the highest reading in the same hour reaches near full use. A chart that keeps only the mean would never show those peaks.",
  lines: [
    { label: "highest", color: RED, values: machine.max },
    { label: "mean", color: BLUE, values: machine.mean },
  ],
  yTicks: [0, 25, 50, 75, 100],
  unit: "%",
  axis: { every: 24, label: (hour) => `day ${hour / 24 + 1}` },
});

await Bun.write(new URL("../charts/size.svg", import.meta.url), size);
await Bun.write(new URL("../charts/p99.svg", import.meta.url), ways);
await Bun.write(new URL("../charts/hidden.svg", import.meta.url), hidden);
