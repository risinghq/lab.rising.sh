/** Runs one server process. The bench starts several on one port. */
import { SQL } from "bun";
import { Database } from "bun:sqlite";
import { PageEncoder } from "./encoding";
import { FreshPages, KeptPages } from "./pages";
import { PostgresStore } from "./postgres-store";
import { routes } from "./server";
import type { Settings } from "./settings";
import { SqliteStore } from "./sqlite-store";
import type { PostStore } from "./store";

const settings: Settings = JSON.parse(Bun.env.SETTINGS!);

function openStore({ database, likes, connections }: Settings): PostStore {
  if (database.startsWith("postgres:"))
    return new PostgresStore(new SQL(database, { max: connections }), likes);
  const db = new Database(database);
  // In WAL mode a commit is one append to the log, and FULL waits until it is on disk.
  db.run("PRAGMA journal_mode = WAL");
  db.run("PRAGMA synchronous = FULL");
  db.run("PRAGMA mmap_size = 1000000000");
  return new SqliteStore(db);
}

const store = openStore(settings);
const encoder = new PageEncoder(settings.encoding);
const fresh = new FreshPages(store, encoder);
const pages = settings.keepMs
  ? new KeptPages(fresh, {
      forMs: settings.keepMs,
      posts: 1000,
      now: () => performance.now(),
    })
  : fresh;

Bun.serve({
  port: settings.port,
  hostname: "0.0.0.0",
  // Several processes share the port, and Linux spreads connections over them.
  reusePort: true,
  idleTimeout: 0,
  routes: routes({ store, pages, encoder, secret: settings.secret }),
  fetch: () => new Response(null, { status: 404 }),
  error: () => new Response(null, { status: 503 }),
});

// Tells the process that started this one, if there is one, that it listens.
process.send?.("listening");
