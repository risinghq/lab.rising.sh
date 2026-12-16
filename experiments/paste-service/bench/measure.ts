/** Runs the tests on a real Postgres server. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { backup } from "./runs/backup";
import { bot } from "./runs/bot";
import { expiry } from "./runs/expiry";
import { fill } from "./runs/fill";
import { queries } from "./runs/queries";
import { LIFETIMES, MEAN_BYTES, PASTES } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/paste-service-bench`);
try {
  await measure({
    lab,
    // The expiry run deletes rows, so it goes last.
    runs: { fill, queries, backup, bot, expiry },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, pastes: PASTES, meanBytes: MEAN_BYTES, lifetimes: LIFETIMES },
  });
} finally {
  await lab.close();
}
process.exit(0);
