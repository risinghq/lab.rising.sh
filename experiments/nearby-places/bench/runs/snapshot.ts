import { family } from "@lab/bench-kit/usage";
import { readdirSync, readFileSync, statSync } from "node:fs";
import type { Lab } from "../lab";
import { pathOf } from "../queries";
import { PORT } from "../server-address";

const FIRST_SEARCHES = 1000;

/** What a snapshot costs: to take, to keep, and to start a machine from. */
export async function snapshot(lab: Lab) {
  const { directory, seconds } = await lab.takeSnapshot();
  const bytes = Object.fromEntries(
    readdirSync(directory).map((file) => [
      file,
      statSync(`${directory}/${file}`).size,
    ]),
  );
  // Out of the page cache, as on a machine that just got the files.
  for (const file of Object.keys(bytes)) await forget(`${directory}/${file}`);
  const cold = await startMachine(lab);
  const warm = await startMachine(lab);
  return { takenSeconds: seconds, bytes, cold, warm };
}

async function forget(file: string): Promise<void> {
  const dropped = Bun.spawn(
    [
      "dd",
      `of=${file}`,
      "oflag=nocache",
      "conv=notrunc,fdatasync",
      "count=0",
      "status=none",
    ],
    { stdin: "ignore" },
  );
  if (await dropped.exited) throw new Error(`Cannot forget ${file}`);
}

async function startMachine(lab: Lab) {
  const started = performance.now();
  const server = await lab.startFollowing();
  try {
    const readyMs = Math.round(performance.now() - started);
    const firstMs: number[] = [];
    for (const query of lab.queries.slice(0, FIRST_SEARCHES)) {
      const asked = performance.now();
      await (await fetch(`http://127.0.0.1:${PORT}${pathOf(query)}`)).text();
      firstMs.push(performance.now() - asked);
    }
    firstMs.sort((a, b) => a - b);
    const at = (share: number) =>
      Number(firstMs[Math.floor(share * firstMs.length)]!.toFixed(1));
    return {
      readyMs,
      firstSearchesMs: { p50: at(0.5), p99: at(0.99) },
      memory: memoryOf(server.pids.flatMap(family)),
    };
  } finally {
    await server.stop();
  }
}

/** Memory of the processes in MB. `shared` counts a page once, however many map it. */
function memoryOf(pids: number[]) {
  const mapped = pids.map((pid) => {
    const text = readFileSync(`/proc/${pid}/smaps_rollup`, "utf8");
    const kb = (name: string) =>
      Number(new RegExp(`^${name}:\\s+(\\d+)`, "m").exec(text)![1]);
    return { rss: kb("Rss"), pss: kb("Pss") };
  });
  const mb = (name: "rss" | "pss") =>
    Math.round(mapped.reduce((sum, one) => sum + one[name], 0) / 1024);
  return { processes: pids.length, addedUp: mb("rss"), shared: mb("pss") };
}
