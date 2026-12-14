/**
 * Runs the whole bench as root on a Linux machine with Postgres 18, PostGIS and
 * DuckDB. Name runs to do only those. `get-places.sh` makes the file it reads.
 */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { agreement } from "./runs/agreement";
import { capacities } from "./runs/capacities";
import { cells } from "./runs/cells";
import { cover } from "./runs/cover";
import { edits } from "./runs/edits";
import { snapshot } from "./runs/snapshot";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/nearby-places-bench`;

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    runs: { cover, cells, snapshot, edits, agreement, capacities },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL("../results.json", import.meta.url),
    about: { share: lab.cpus },
  });
} finally {
  await lab.close();
}
process.exit(0);
