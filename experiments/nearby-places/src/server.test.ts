import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Changes } from "./changes";
import { distanceFrom, type Point } from "./geo";
import { Grid } from "./grid";
import { type Place, toDegrees, toE7 } from "./place";
import { type Order, PlaceIndex } from "./search";
import { routes } from "./server";
import { Snapshot } from "./snapshot";
import { SnapshotWriter } from "./snapshot-writer";

const CATEGORIES = ["café", "hotel", "museum"];
const directory = mkdtempSync(`${tmpdir()}/nearby-places-`);
afterAll(() => rmSync(directory, { recursive: true }));

/** Places where a grid on a globe goes wrong. */
const CENTERS: Record<string, Point> = {
  Singapore: { lat: 1.283, lng: 103.8513 },
  Helsinki: { lat: 60.1699, lng: 24.9384 },
  "the 180° line": { lat: -16.78, lng: 179.999 },
  "the far side of the 180° line": { lat: -16.78, lng: -179.999 },
  "Null Island": { lat: 0, lng: 0 },
  "near the north pole": { lat: 89.9, lng: 10 },
  "the south pole": { lat: -90, lng: 0 },
};

function scatter(): Place[] {
  let seed = 7;
  const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
  return Object.values(CENTERS).flatMap(({ lat, lng }, group) =>
    Array.from({ length: 1500 }, (_, number) => {
      const south = lat + (random() - 0.5) * 0.14;
      const wide = 0.14 / Math.max(Math.cos((lat * Math.PI) / 180), 0.0004);
      const east = lng + (random() - 0.5) * wide;
      return {
        id: group * 1500 + number + 1,
        latE7: toE7(Math.min(Math.max(south, -90), 90)),
        lngE7: toE7(((((east + 180) % 360) + 360) % 360) - 180),
        category: Math.floor(random() ** 3 * CATEGORIES.length),
        name: `Place ${"é".repeat(number % 3)}${number}`,
      };
    }),
  );
}

const places = scatter();

function open(geohashLength: number): Snapshot {
  const grid = new Grid(geohashLength);
  const cell = ({ latE7, lngE7 }: Place) =>
    grid.row(latE7) * grid.columns + grid.column(lngE7);
  const path = `${directory}/${geohashLength}`;
  const writer = new SnapshotWriter(path, {
    geohashLength,
    categories: CATEGORIES,
    slot: null,
  });
  places.toSorted((a, b) => cell(a) - cell(b)).forEach((p) => writer.add(p));
  writer.finish();
  return Snapshot.open(path);
}

const snapshots = new Map([5, 6, 7].map((length) => [length, open(length)]));

function api({
  length = 6,
  order = "nearest" as Order,
  changes = new Changes(),
  ready = true,
} = {}) {
  const index = new PlaceIndex(snapshots.get(length)!, changes, order);
  const { GET } = routes({
    search: (query) => index.search(query),
    categories: CATEGORIES,
    ready: () => ready,
  })["/places/nearby"];
  return async (asked: Record<string, string | number>) => {
    const query = new URLSearchParams(
      Object.entries(asked).map(([name, value]) => [name, String(value)]),
    );
    const answer = await GET(
      new Request(`http://localhost/places/nearby?${query}`),
    );
    return {
      status: answer.status,
      body: answer.ok ? ((await answer.json()) as Page) : null,
    };
  };
}

interface Page {
  places: { id: number; name: string; category: string; distance: number }[];
  nextCursor: string | null;
}

/** Looks at every place there is. */
function bruteForce(
  from: Place[],
  center: Point,
  radius: number,
  category?: string,
) {
  const metres = distanceFrom(center);
  return from
    .filter((place) => !category || CATEGORIES[place.category] === category)
    .map((place) => ({
      id: place.id,
      name: place.name,
      category: CATEGORIES[place.category]!,
      distance: metres(toDegrees(place.latE7), toDegrees(place.lngE7)),
    }))
    .filter(({ distance }) => distance <= radius)
    .sort((a, b) => a.distance - b.distance || a.id - b.id)
    .map((place) => ({ ...place, distance: Math.round(place.distance) }));
}

describe("a search finds the nearest places", () => {
  for (const [where, center] of Object.entries(CENTERS))
    test(where, async () => {
      for (const length of [5, 6, 7])
        for (const order of ["nearest", "all"] as const)
          for (const radius of [500, 5000])
            for (const category of [undefined, "museum"]) {
              const { body } = await api({ length, order })({
                ...center,
                radius,
                ...(category && { category }),
              });
              const expected = bruteForce(places, center, radius, category);
              expect(body!.places).toEqual(expected.slice(0, 20));
            }
      // The circle must hold enough places to mean something.
      expect(bruteForce(places, center, 5000).length).toBeGreaterThan(100);
    });
});

test("pages follow each other without a gap or a repeat", async () => {
  const search = api();
  const asked = { ...CENTERS.Helsinki!, radius: 2000, limit: 7 };
  const seen: number[] = [];
  let cursor: string | null = null;
  do {
    const { body } = await search({ ...asked, ...(cursor && { cursor }) });
    seen.push(...body!.places.map(({ id }) => id));
    cursor = body!.nextCursor;
  } while (cursor);
  expect(seen).toEqual(
    bruteForce(places, CENTERS.Helsinki!, 2000).map(({ id }) => id),
  );
});

test("a search sees places that were added, moved, changed and removed", async () => {
  const center = CENTERS.Singapore!;
  const [gone, moved, renamed] = bruteForce(places, center, 5000).map(
    ({ id }) => places.find((place) => place.id === id)!,
  ) as [Place, Place, Place];
  const far = { ...moved, latE7: toE7(50) };
  const edited = { ...renamed, name: "New name", category: 2 };
  const added = {
    id: 1_000_000,
    latE7: toE7(center.lat),
    lngE7: toE7(center.lng),
    category: 0,
    name: "New",
  };
  const changes = new Changes();
  const now = [
    { id: gone.id, place: null },
    { id: moved.id, place: far },
    { id: edited.id, place: edited },
    { id: added.id, place: added },
  ];
  // Postgres may send the same changes again.
  for (const change of [...now, ...now]) changes.apply(change);

  const touched = new Set(now.map(({ id }) => id));
  const current = places
    .filter(({ id }) => !touched.has(id))
    .concat(far, edited, added);
  const { body } = await api({ changes })({ ...center, radius: 5000 });
  expect(body!.places).toEqual(bruteForce(current, center, 5000).slice(0, 20));
});

describe("a search is refused", () => {
  const asked = { ...CENTERS.Singapore!, radius: 1000 };
  const refused: Record<string, Record<string, string | number>> = {
    "a radius over 5 km": { ...asked, radius: 5001 },
    "a point off the map": { ...asked, lat: 91 },
    "an empty coordinate": { ...asked, lat: "" },
    "a category that does not exist": { ...asked, category: "volcano" },
    "half a result": { ...asked, limit: 1.5 },
    "a cursor that is not one": { ...asked, cursor: "nonsense" },
  };
  for (const [what, query] of Object.entries(refused))
    test(what, async () => expect((await api()(query)).status).toBe(400));

  test("a cursor from another search", async () => {
    const first = { ...asked, limit: 5 };
    const { body } = await api()(first);
    const cursor = body!.nextCursor!;
    expect((await api()({ ...first, cursor })).status).toBe(200);
    expect((await api()({ ...first, radius: 900, cursor })).status).toBe(400);
  });

  test("an index that is not up to date", async () =>
    expect((await api({ ready: false })(asked)).status).toBe(503));
});
