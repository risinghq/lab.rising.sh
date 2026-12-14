import { refuse, type Env } from "./env.ts";

const MACHINE = /bot|crawl|spider|headless|lighthouse|preview/i;
const PHONE = /mobi|android/i;
const LONGEST = 200;
/** Analytics Engine drops a row whose index is longer, in bytes. */
const LONGEST_INDEX = 96;

const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length <= LONGEST;

/**
 * Adds one page view to the `lab_views` dataset: the page, the site before it,
 * the country, and phone or computer. Nothing in a row says who the reader is.
 */
export async function view(request: Request, env: Env): Promise<Response> {
  const { origin } = new URL(request.url);
  if (request.method !== "POST") return refuse(405, "Use POST");
  if (request.headers.get("origin") !== origin) return refuse(403, "Other sites cannot call this");

  const sent = await request.json<{ path?: unknown; from?: unknown } | null>().catch(() => null);
  const { path, from } = sent ?? {};
  if (!isText(path) || !/^\/[\w./-]*$/.test(path) || !isText(from))
    return refuse(400, "Not a view");

  const page = await env.ASSETS.fetch(origin + path, { method: "HEAD" });
  const agent = request.headers.get("user-agent") ?? "";
  if (page.ok && !MACHINE.test(agent)) {
    env.VIEWS.writeDataPoint({
      indexes: [path.slice(0, LONGEST_INDEX)],
      blobs: [
        path,
        from,
        String(request.cf?.country ?? ""),
        PHONE.test(agent) ? "phone" : "computer",
      ],
    });
  }
  return new Response(null, { status: 204 });
}
