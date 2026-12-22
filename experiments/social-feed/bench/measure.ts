/** Runs the whole bench on a Linux machine with Postgres 18 and Redis. Name runs to do only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab, PEOPLE } from "./lab";
import { commands } from "./runs/commands";
import { famousPost } from "./runs/famous-post";
import { killed } from "./runs/killed";
import { lost } from "./runs/lost";
import { merge } from "./runs/merge";
import { pushes } from "./runs/pushes";
import { reads } from "./runs/reads";
import { size } from "./runs/size";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/social-feed-bench`;

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    // The last ones change who follows whom.
    runs: { size, pushes, commands, reads, lost, killed, merge, famousPost },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, people: PEOPLE },
  });
} finally {
  await lab.close();
}
process.exit(0);
