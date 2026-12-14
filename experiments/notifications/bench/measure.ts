/** Runs the tests on a real Postgres and Redis. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { CUSTOMERS, Lab } from "./lab";
import { accept } from "./runs/accept";
import { campaignCrash } from "./runs/campaign-crash";
import { comeBack } from "./runs/come-back";
import { doubled } from "./runs/doubled";
import { likes } from "./runs/likes";
import { newsletterDay } from "./runs/newsletter-day";
import { slowMail } from "./runs/slow-mail";
import { turnedOff } from "./runs/turned-off";

// Bun allows 256 calls at the same time, and some runs want more.
process.env.BUN_CONFIG_MAX_HTTP_REQUESTS = "4096";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/notifications-bench`);
try {
  await measure({
    lab,
    runs: { accept, newsletterDay, slowMail, doubled, comeBack, likes, campaignCrash, turnedOff },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, customers: CUSTOMERS },
  });
} finally {
  await lab.close();
}
process.exit(0);
