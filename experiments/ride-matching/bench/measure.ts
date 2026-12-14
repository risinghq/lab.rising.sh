/** Runs the tests on a real Postgres and Redis. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { DRIVERS, Lab } from "./lab";
import { concert } from "./runs/concert";
import { nearest } from "./runs/nearest";
import { offers } from "./runs/offers";
import { positions } from "./runs/positions";
import { restart } from "./runs/restart";
import { roads } from "./runs/roads";
import { killed, whole } from "./runs/whole";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/ride-matching-bench`);
try {
  await measure({
    lab,
    runs: { positions, nearest, roads, restart, concert, offers, whole, killed },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, drivers: DRIVERS },
  });
} finally {
  await lab.close();
}
process.exit(0);
