/** The same search API, answered by PostGIS. */
import { SQL } from "bun";
import { readCategories } from "../src/places-table";
import { routes } from "../src/server";
import { type Form, searchPostgis } from "./postgis-search";

export interface PostgisSettings {
  port: number;
  database: string;
  connections: number;
  form: Form;
}

const settings: PostgisSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, {
  max: settings.connections,
  idleTimeout: 0,
});

Bun.serve({
  port: settings.port,
  hostname: "0.0.0.0",
  reusePort: true,
  idleTimeout: 0,
  routes: routes({
    search: (query) => searchPostgis(sql, settings.form, query),
    categories: await readCategories(sql),
    ready: () => true,
  }),
  fetch: () => new Response(null, { status: 404 }),
});
process.send?.("listening");
