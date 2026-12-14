/** Runs the whole bench as root on a Linux machine with Postgres 18. Name runs to do only those. */
import { type Capacity, capacity } from "@lab/bench-kit/capacity";
import { measure } from "@lab/bench-kit/sittings";
import { ONE_CPU, OTHER_ENCODINGS, STEPS, withProcesses } from "./designs";
import { type Design, Lab } from "./lab";
import { probe, type ProbeResult } from "./probe";
import { connections } from "./runs/connections";
import { encodings } from "./runs/encodings";
import { hold } from "./runs/hold";
import { hotPost } from "./runs/hot-post";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/front-page-bench`;

async function capacities(
  lab: Lab,
  designs: Record<string, Design>,
  from?: number,
) {
  const results: Record<string, Capacity<ProbeResult>> = {};
  for (const [name, design] of Object.entries(designs)) {
    console.log(`  ${name}`);
    results[name] = await capacity(
      (perSecond) => probe(lab, design, { perSecond }),
      from,
    );
  }
  return results;
}

const RUNS: Record<string, (lab: Lab) => Promise<unknown>> = {
  encodings,
  hotPost,
  steps: (lab) => capacities(lab, STEPS),
  otherEncodings: (lab) => capacities(lab, OTHER_ENCODINGS),
  processes: (lab) =>
    capacities(lab, {
      1: withProcesses(1),
      2: withProcesses(2),
      4: withProcesses(4),
    }),
  oneCpu: (lab) => capacities(lab, ONE_CPU, 1000),
  connections,
  hold,
};

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    runs: RUNS,
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL("../results.json", import.meta.url),
    about: { share: lab.cpus },
  });
} finally {
  await lab.close();
}
process.exit(0);
