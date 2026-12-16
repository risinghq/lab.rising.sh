/** Runs the order-matching tests on one day of Nasdaq's feed. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { clock } from "./runs/clock";
import { database } from "./runs/database";
import { failover } from "./runs/failover";
import { feed } from "./runs/feed";
import { log } from "./runs/log";
import { speed } from "./runs/speed";
import { threads } from "./runs/threads";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/order-matching-bench`);
await measure({
  lab,
  runs: { speed, threads, database, log, failover, clock, feed },
  only: Bun.argv.slice(2),
  sittings: Number(Bun.env.SITTINGS ?? 2),
  file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
  about: { share: lab.cpus, day: lab.day, stocks: lab.stocks.map(({ symbol, messages, check }) => ({ symbol, messages, check })) },
});
process.exit(0);
