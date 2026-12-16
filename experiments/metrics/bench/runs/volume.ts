import { gzipSync } from "node:zlib";
import { Chunk, unpack, type Packed } from "../../src/gorilla";
import { METRICS, type Lab, type Series } from "../lab";
import { CHUNK_SECONDS } from "../settings";

/** Real machine readings packed as Gorilla blocks, against 16 bytes a point and against gzip. */
export async function volume(lab: Lab) {
  const all = await lab.machines();
  const byMetric: Record<string, { series: number; points: number; bytes: number }> = {};
  const blocks: Packed[] = [];
  let points = 0;
  let bytes = 0;
  const started = performance.now();
  for (const series of all) {
    const packed = pack(series);
    blocks.push(...packed);
    const size = packed.reduce((total, block) => total + block.bytes.length, 0);
    const metric = (byMetric[series.metric] ??= { series: 0, points: 0, bytes: 0 });
    metric.series++;
    metric.points += series.times.length;
    metric.bytes += size;
    points += series.times.length;
    bytes += size;
  }
  const packMs = performance.now() - started;
  const readStarted = performance.now();
  let sum = 0;
  for (const block of blocks) unpack(block, (_, value) => (sum += value));
  const unpackMs = performance.now() - readStarted;
  return {
    machines: new Set(all.map((s) => s.machine)).size,
    series: all.length,
    points,
    blocks: blocks.length,
    gorillaBytesPerPoint: round(bytes / points),
    gzipBytesPerPoint: round(gzipped(all) / points),
    packNsPerPoint: round((packMs * 1e6) / points),
    unpackNsPerPoint: round((unpackMs * 1e6) / points),
    medianGapSeconds: medianGap(all),
    byMetric: Object.fromEntries(
      METRICS.filter((m) => byMetric[m]).map((m) => {
        const { series, points, bytes } = byMetric[m]!;
        return [m, { series, points, bytesPerPoint: round(bytes / points) }];
      }),
    ),
    checksum: sum,
  };
}

/** One block for each two hours of the series. */
export function pack(series: Pick<Series, "times" | "values">): Packed[] {
  const blocks: Packed[] = [];
  let chunk = new Chunk();
  let end = -Infinity;
  series.times.forEach((time, i) => {
    if (time >= end) {
      if (chunk.points) blocks.push(chunk.finish());
      chunk = new Chunk();
      end = time - (time % CHUNK_SECONDS) + CHUNK_SECONDS;
    }
    chunk.append(time, series.values[i]!);
  });
  if (chunk.points) blocks.push(chunk.finish());
  return blocks;
}

/** The same points as 8-byte times and 8-byte values, gzipped series by series. */
function gzipped(all: Series[]): number {
  let total = 0;
  for (const { times, values } of all) {
    const raw = new Float64Array(times.length * 2);
    times.forEach((time, i) => ((raw[2 * i] = time), (raw[2 * i + 1] = values[i]!)));
    total += gzipSync(raw).length;
  }
  return total;
}

function medianGap(all: Series[]): number {
  const gaps = all.filter((s) => s.metric === "cpu").flatMap((s) => s.times.slice(1).map((t, i) => t - s.times[i]!));
  gaps.sort((a, b) => a - b);
  return gaps[Math.floor(gaps.length / 2)] ?? 0;
}

export const round = (n: number) => Number(n.toPrecision(3));
