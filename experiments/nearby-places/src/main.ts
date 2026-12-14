/** Runs one machine: several searchers, and the follower that keeps them up to date. */
import { fileURLToPath } from "node:url";
import { Follower } from "./follower";
import type { ToSearcher } from "./messages";
import { readIntoMemory } from "./page-cache";
import type { Settings } from "./settings";
import { Snapshot } from "./snapshot";

const settings: Settings = JSON.parse(Bun.env.SETTINGS!);
const SEARCHER = fileURLToPath(new URL("./searcher.ts", import.meta.url));

const searchers = Array.from({ length: settings.searchers }, start);
const tell = (message: ToSearcher) => {
  for (const { process } of searchers) process.send(message);
};

await readIntoMemory(settings.snapshot);
if (settings.database) {
  const follower = new Follower({
    database: settings.database,
    slot: Snapshot.open(settings.snapshot).manifest.slot!,
    pollMs: settings.pollMs,
    apply: (changes) => tell({ changes }),
  });
  void follower.follow();
  await follower.ready;
}
tell({ ready: true });
await Promise.all(searchers.map(({ ready }) => ready));

// Tells the process that started this one, if there is one, that it listens.
process.send?.("listening");

function start() {
  const ready = Promise.withResolvers<void>();
  const child = Bun.spawn([process.execPath, SEARCHER], {
    stdout: "inherit",
    stderr: "inherit",
    ipc: () => ready.resolve(),
    onExit: (_, code) => {
      // The machine leaves the load balancer, and whoever runs it starts it again.
      console.error(`A searcher ended with code ${code}`);
      process.exit(1);
    },
  });
  return { process: child, ready: ready.promise };
}
