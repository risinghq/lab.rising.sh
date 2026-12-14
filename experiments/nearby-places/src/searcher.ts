/** One process that answers searches. `main.ts` starts it and sends it the changes. */
import { Changes } from "./changes";
import type { ToSearcher } from "./messages";
import { PlaceIndex } from "./search";
import { routes } from "./server";
import type { Settings } from "./settings";
import { Snapshot } from "./snapshot";

const settings: Settings = JSON.parse(Bun.env.SETTINGS!);
const snapshot = Snapshot.open(settings.snapshot);
const changes = new Changes();
const index = new PlaceIndex(snapshot, changes, settings.order);
let ready = false;

process.on("message", (message: ToSearcher) => {
  if ("changes" in message)
    return message.changes.forEach((change) => changes.apply(change));
  ready = true;
  process.send!("ready");
});
process.on("disconnect", () => process.exit());

Bun.serve({
  port: settings.port,
  hostname: "0.0.0.0",
  // The searchers share the port, and Linux spreads connections over them.
  reusePort: true,
  idleTimeout: 0,
  routes: routes({
    search: (query) => index.search(query),
    categories: snapshot.manifest.categories,
    ready: () => ready,
  }),
  fetch: () => new Response(null, { status: 404 }),
});
