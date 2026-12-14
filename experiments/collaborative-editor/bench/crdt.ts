import { measure } from "@lab/bench-kit/sittings";
import { memory } from "./crdt/memory";
import { mixing } from "./crdt/mixing";
import { paper } from "./crdt/paper";
import { returning } from "./crdt/returning";
import { readTrace, type Trace } from "./trace";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/collaborative-editor-bench`;

// Nothing here needs a server or a disk, so it runs apart from measure.ts.
await measure<Trace>({
  lab: await readTrace(DIRECTORY),
  runs: { paper, returning, mixing, memory },
  only: process.argv.slice(2),
  sittings: 2,
  file: new URL("../results-crdt.json", import.meta.url),
});
