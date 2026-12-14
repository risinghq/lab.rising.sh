/** Runs the whole bench on a Linux machine with Postgres 18 and Redis. Name runs to do only those. */
import { measure } from "@lab/bench-kit/sittings";
import { JOBS, Lab } from "./lab";
import { clock } from "./runs/clock";
import { failures } from "./runs/failures";
import { handOffs } from "./runs/hand-offs";
import { midnight } from "./runs/midnight";
import { openTransaction } from "./runs/open-transaction";
import { reports } from "./runs/reports";
import { size } from "./runs/size";
import { starts } from "./runs/starts";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/job-scheduler-bench`;

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    runs: { size, clock, starts, reports, openTransaction, handOffs, midnight, failures },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, jobs: JOBS, loadSeconds: lab.loadSeconds },
  });
} finally {
  await lab.close();
}
process.exit(0);
