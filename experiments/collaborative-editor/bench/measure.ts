/**
 * Runs the whole bench as root on a Linux machine with Postgres 18. Name runs to
 * do only those. It downloads the recorded paper that some of them type.
 */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { behind } from "./runs/behind";
import { crash } from "./runs/crash";
import { crdt } from "./runs/crdt";
import { far } from "./runs/far";
import { frozen } from "./runs/frozen";
import { logWrite } from "./runs/log-write";
import { manyDocuments } from "./runs/many-documents";
import { merging } from "./runs/merging";
import { oneDocument } from "./runs/one-document";
import { opening } from "./runs/opening";
import { slow } from "./runs/slow";

const RUNS = {
  logWrite,
  oneDocument,
  manyDocuments,
  opening,
  merging,
  crdt,
  behind,
  slow,
  crash,
  frozen,
  far,
};

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/collaborative-editor-bench`;

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    runs: RUNS,
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL("../results.json", import.meta.url),
    about: { share: lab.cpus },
  });
} finally {
  await lab.close();
}
process.exit(0);
