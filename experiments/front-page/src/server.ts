import type { PageEncoder } from "./encoding";
import type { Pages } from "./pages";
import type { NewPost } from "./post";
import type { PostStore } from "./store";
import { personOf } from "./token";

export interface ServerOptions {
  store: PostStore;
  pages: Pages;
  encoder: PageEncoder;
  secret: string;
}

const LONGEST = { title: 200, summary: 500, body: 50_000 };

/** The site's API, as the routes `Bun.serve` takes. */
export function routes({ store, pages, encoder, secret }: ServerOptions) {
  return {
    "/posts": {
      GET: async (request: Request) =>
        encoder.respond(await pages.frontPage(), request),

      POST: async (request: Request) => {
        const authorId = personOf(request, secret);
        if (authorId === null) return new Response(null, { status: 401 });
        const text = parseText(await request.json().catch(() => null));
        if (!text) return new Response(null, { status: 400 });
        const id = await store.publish({ ...text, authorId });
        return Response.json(
          { id },
          { status: 201, headers: { location: `/posts/${id}` } },
        );
      },
    },

    "/posts/:id": {
      GET: async (request: Bun.BunRequest<"/posts/:id">) => {
        const id = parseId(request.params.id);
        if (id === null) return new Response(null, { status: 404 });
        return encoder.respond(await pages.post(id), request);
      },
    },

    "/posts/:id/like": {
      PUT: async (request: Bun.BunRequest<"/posts/:id/like">) => {
        const personId = personOf(request, secret);
        if (personId === null) return new Response(null, { status: 401 });
        const postId = parseId(request.params.id);
        const found =
          postId !== null && (await store.like({ postId, personId }));
        return new Response(null, { status: found ? 204 : 404 });
      },
    },
  };
}

function parseId(text: string): number | null {
  return /^[1-9]\d{0,8}$/.test(text) ? Number(text) : null;
}

function parseText(value: unknown): Omit<NewPost, "authorId"> | null {
  const { title, summary, body } = (value ?? {}) as Record<string, unknown>;
  const fits = (text: unknown, longest: number): text is string =>
    typeof text === "string" && text.length > 0 && text.length <= longest;
  if (
    !fits(title, LONGEST.title) ||
    !fits(summary, LONGEST.summary) ||
    !fits(body, LONGEST.body)
  )
    return null;
  return { title, summary, body };
}
