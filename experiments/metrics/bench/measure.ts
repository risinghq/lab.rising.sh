/** Runs the tests on Alibaba's public traces. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { alarm } from "./runs/alarm";
import { labels } from "./runs/labels";
import { p99 } from "./runs/p99";
import { volume } from "./runs/volume";
import { year } from "./runs/year";
import { CALL_ROWS, MACHINE_ROWS } from "./settings";

const lab = new Lab(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/metrics-bench`);
await measure({
  lab,
  runs: { volume, labels, year, p99, alarm },
  only: Bun.argv.slice(2),
  sittings: Number(Bun.env.SITTINGS ?? 2),
  file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
  about: { machineRows: MACHINE_ROWS, callRows: CALL_ROWS },
});
process.exit(0);
