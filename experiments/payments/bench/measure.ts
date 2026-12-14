/** Runs the tests on a real Postgres. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { atOnce } from "./runs/at-once";
import { books } from "./runs/books";
import { everythingFails } from "./runs/everything-fails";
import { forgottenKey } from "./runs/forgotten-key";
import { nightly } from "./runs/nightly";
import { openTransaction } from "./runs/open-transaction";
import { rate } from "./runs/rate";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/payments-bench`);
try {
  await measure({
    lab,
    runs: { rate, openTransaction, atOnce, books, forgottenKey, everythingFails, nightly },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus },
  });
} finally {
  await lab.close();
}
process.exit(0);
