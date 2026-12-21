/** Runs the whole bench on a Linux machine with Redis. Name runs to do only those. */
import { measure } from "@lab/bench-kit/sittings";
import { KEYS, Lab } from "./lab";
import { limitChange } from "./runs/limit-change";
import { memory } from "./runs/memory";
import { outage } from "./runs/outage";
import { pace } from "./runs/pace";
import { race } from "./runs/race";
import { shards } from "./runs/shards";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/rate-limiter-bench`);
try {
  await measure({
    lab,
    runs: { race, memory, pace, shards, limitChange, outage },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "results.json", import.meta.url),
    about: { share: lab.cpus, keys: KEYS },
  });
} finally {
  await lab.close();
}
process.exit(0);
