/** One server process. Several share the port. */
import { SQL } from "bun";
import { readNumbered, readPaste, type Answer } from "./read";

const { port, database, connections } = JSON.parse(Bun.env.SETTINGS!) as {
  port: number;
  database: string;
  connections: number;
};
const sql = new SQL(database, { max: connections });

const respond = (read: Answer) =>
  read.status === 200 ? new Response(read.body) : new Response(null, { status: read.status });

Bun.serve({
  port,
  reusePort: true,
  routes: {
    "/p/:id": async (request) => respond(await readPaste(sql, request.params.id)),
    "/n/:n": async (request) => respond(await readNumbered(sql, Number(request.params.n))),
  },
});
process.send!("listening");
