/** One server: GET /feed/PERSON, and /gather/PERSON for the same page without the lists. */
import { App, type AppOptions } from "./app";
import { Busy } from "./gate";

export interface ServerSettings extends AppOptions {
  port: number;
}

const settings: ServerSettings = JSON.parse(Bun.env.SETTINGS!);
const app = await App.open(settings);
setInterval(() => app.famous.refresh().catch(() => {}), 5000);

async function page(path: string) {
  const [, way, person] = path.split("/");
  if (way === "feed") return app.feed.page(Number(person));
  if (way === "gather") return app.feed.gather(await app.posts.following(Number(person)));
  return [];
}

Bun.serve({
  port: settings.port,
  hostname: "0.0.0.0",
  reusePort: true,
  idleTimeout: 0,
  async fetch(request) {
    try {
      return Response.json(await page(new URL(request.url).pathname));
    } catch (error) {
      if (!(error instanceof Busy)) console.error(error);
      return new Response(null, { status: 503, headers: { "retry-after": "1" } });
    }
  },
});
process.send?.("ready");
