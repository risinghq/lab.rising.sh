/** Runs the tests on real Postgres and Redis servers. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { count } from "./runs/count";
import { rebuild } from "./runs/rebuild";
import { sort } from "./runs/sort";
import { ties } from "./runs/ties";
import { traffic } from "./runs/traffic";
import { PLAYERS } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/leaderboard-bench`);
try {
  await measure({
    lab,
    runs: { count, rebuild, sort, traffic, ties },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, players: PLAYERS },
  });
} finally {
  await lab.close();
}
process.exit(0);
