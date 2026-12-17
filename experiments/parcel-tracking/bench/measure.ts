/** Runs the tests on a real Postgres server. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { ingest } from "./runs/ingest";
import { readers } from "./runs/readers";
import { tell } from "./runs/tell";
import { READS, REPLAY, TELL, UPLOADS } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/parcel-tracking-bench`);
try {
  await measure({
    lab,
    runs: { ingest, readers, tell },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, replay: REPLAY, uploads: UPLOADS, reads: READS, tell: TELL },
  });
} finally {
  await lab.close();
}
process.exit(0);
