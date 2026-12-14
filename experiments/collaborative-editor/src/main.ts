/** Runs one server process. */
import { SQL } from "bun";
import { PostgresStore } from "./postgres-store";
import { serve } from "./server";
import type { Settings } from "./settings";

const settings: Settings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: settings.connections });

serve({ ...settings, store: new PostgresStore(sql) });

// Tells the process that started this one, if there is one, that it listens.
process.send?.("listening");
