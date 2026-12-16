/** Runs the tests on a real Postgres server. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { lookup } from "./runs/lookup";
import { serve } from "./runs/serve";
import { trending } from "./runs/trending";
import { typing } from "./runs/typing";
import { DAY, HOURS, NOW } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/autocomplete-bench`);
try {
  await measure({
    lab,
    runs: { lookup, typing, serve, trending },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, day: DAY, hours: HOURS, now: NOW },
  });
} finally {
  await lab.close();
}
process.exit(0);
