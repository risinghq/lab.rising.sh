import { readCursor, writeCursor } from "./cursor";
import type { Answer, Query } from "./search";

const LONGEST_RADIUS_M = 5000;
const MOST_RESULTS = 50;

export interface ServerOptions {
  search: (query: Query) => Answer | Promise<Answer>;
  categories: string[];
  /** False until the index has every change. An index that lags would answer "nothing here". */
  ready: () => boolean;
}

/** The search API, as the routes `Bun.serve` takes. */
export function routes({ search, categories, ready }: ServerOptions) {
  const categoryNumbers = new Map(categories.map((name, at) => [name, at]));
  return {
    "/ready": {
      GET: () => new Response(null, { status: ready() ? 200 : 503 }),
    },

    "/places/nearby": {
      GET: async (request: Request) => {
        const query = parseQuery(request.url, categoryNumbers);
        if (!query) return new Response(null, { status: 400 });
        if (!ready())
          return new Response(null, {
            status: 503,
            headers: { "retry-after": "1" },
          });
        const { places } = await search(query);
        return Response.json({
          places: places.map(({ id, name, category, distance }) => ({
            id,
            name,
            category: categories[category],
            distance: Math.round(distance),
          })),
          nextCursor:
            places.length === query.limit
              ? writeCursor(query, places.at(-1)!)
              : null,
        });
      },
    },
  };
}

function parseQuery(
  url: string,
  categoryNumbers: Map<string, number>,
): Query | null {
  const values = new URL(url).searchParams;
  const lat = number(values.get("lat"), -90, 90);
  const lng = number(values.get("lng"), -180, 180);
  const radius = number(values.get("radius"), 1, LONGEST_RADIUS_M);
  const limit = number(values.get("limit") ?? "20", 1, MOST_RESULTS);
  if (lat === null || lng === null || radius === null) return null;
  if (limit === null || !Number.isInteger(limit)) return null;

  const name = values.get("category");
  const category = name === null ? null : categoryNumbers.get(name);
  if (category === undefined) return null;

  const asked = { center: { lat, lng }, radius, category };
  const cursor = values.get("cursor");
  const after = cursor === null ? null : readCursor(cursor, asked);
  if (cursor !== null && !after) return null;
  return { ...asked, limit, after };
}

function number(text: string | null, low: number, high: number) {
  const value = text?.trim() ? Number(text) : NaN;
  return value >= low && value <= high ? value : null;
}
