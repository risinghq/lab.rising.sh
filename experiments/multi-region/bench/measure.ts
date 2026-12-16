/** Runs the tests on three Postgres servers joined by slow links. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { commit } from "./runs/commit";
import { distance } from "./runs/distance";
import { lostRegion } from "./runs/lost-region";
import { ownWrite } from "./runs/own-write";
import { split } from "./runs/split";
import { ROUND_TRIP_MS } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/multi-region-bench`);
try {
  await measure({
    lab,
    runs: { distance, ownWrite, commit, lostRegion, split },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "results.json", import.meta.url),
    about: { share: lab.cpus, roundTripMs: ROUND_TRIP_MS },
  });
} finally {
  await lab.close();
}
process.exit(0);
