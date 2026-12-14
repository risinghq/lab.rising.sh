/** Runs the tests on a real Postgres. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab, SEATS } from "./lab";
import { crowd } from "./runs/crowd";
import { locks } from "./runs/locks";
import { rate } from "./runs/rate";
import { silentBank } from "./runs/silent-bank";
import { size } from "./runs/size";
import { slowBank } from "./runs/slow-bank";
import { tabs } from "./runs/tabs";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/ticket-booking-bench`);
try {
  await measure({
    lab,
    runs: { size, tabs, locks, rate, crowd, slowBank, silentBank },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "results.json", import.meta.url),
    about: { share: lab.cpus, seats: SEATS },
  });
} finally {
  await lab.close();
}
process.exit(0);
