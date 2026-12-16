/** Runs the tests on CPython's source releases. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { history } from "./runs/history";
import { releases } from "./runs/releases";
import { shift } from "./runs/shift";
import { size } from "./runs/size";
import { speed } from "./runs/speed";
import { RELEASES } from "./settings";

const lab = new Lab(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/file-sync-bench`);
await measure({
  lab,
  runs: { shift, releases, size, history, speed },
  only: Bun.argv.slice(2),
  sittings: Number(Bun.env.SITTINGS ?? 2),
  file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
  about: { releases: RELEASES },
});
process.exit(0);
