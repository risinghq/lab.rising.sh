/** Runs the tests on real Postgres servers. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { giant } from "./runs/giant";
import { move } from "./runs/move";
import { ninth } from "./runs/ninth";
import { scatter } from "./runs/scatter";
import { writes } from "./runs/writes";

const lab = Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/split-database-bench`);
await measure({
  lab,
  runs: { ninth, writes, scatter, giant, move },
  only: Bun.argv.slice(2),
  sittings: Number(Bun.env.SITTINGS ?? 2),
  file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
  about: { share: lab.cpus, cores: lab.cores },
});
process.exit(0);
