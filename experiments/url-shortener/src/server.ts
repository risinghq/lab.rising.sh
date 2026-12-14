import { parseCreate } from "./create-request";
import { isExpired } from "./link";
import type { Links } from "./links";

export interface ServerOptions {
  links: Links;
  now: () => number;
  /** The creator a request's session belongs to, or null. */
  creatorOf: (request: Request) => string | null;
  origin: string;
}

/** One copy of the URL service: POST /urls and GET /{code}. */
export class Server {
  constructor(private readonly options: ServerOptions) {}

  async handle(request: Request): Promise<Response> {
    const path = request.url.slice(request.url.indexOf("/", 8) + 1);
    try {
      if (path === "urls" && request.method === "POST") return await this.create(request);
      if (request.method === "GET") return await this.open(path);
      return new Response(null, { status: 405 });
    } catch {
      // Postgres is down, or this server already runs all the reads it may.
      return new Response(null, { status: 503, headers: { "retry-after": "1" } });
    }
  }

  private async open(code: string): Promise<Response> {
    const link = await this.options.links.find(code);
    if (!link) return new Response(null, { status: 404 });
    if (isExpired(link, this.options.now())) return new Response(null, { status: 410 });
    return new Response(null, { status: 302, headers: { location: link.url } });
  }

  private async create(request: Request): Promise<Response> {
    const { links, now, creatorOf, origin } = this.options;
    const creatorId = creatorOf(request);
    if (!creatorId) return new Response(null, { status: 401 });

    const wanted = parseCreate(await request.json().catch(() => null), now());
    if ("error" in wanted) return Response.json(wanted, { status: 400 });

    const { url, expiresAt, alias } = wanted;
    const link = await links.create({ url, expiresAt, creatorId }, alias);
    if (!link) return Response.json({ error: "This alias is taken." }, { status: 409 });
    return Response.json(
      {
        code: link.code,
        shortUrl: `${origin}/${link.code}`,
        expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
      },
      { status: 201 },
    );
  }
}
