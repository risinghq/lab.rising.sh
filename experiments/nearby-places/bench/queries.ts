import { seeded } from "@lab/bench-kit/random";
import { type Places, UNCATEGORIZED } from "./world";

/** One search, as the traffic sends it. */
export interface Asked {
  lat: number;
  lng: number;
  radius: number;
  category: string | null;
}

export const LIMIT = 20;
const RADII = [500, 1000, 2000, 5000];
const QUERIES = 200_000;
/** A searcher stands up to this many degrees from a place: about 500 m. */
const AWAY = 0.0045;

/**
 * Searches from where places are, so most come from cities. Half ask for a
 * category, and a common category is asked for more often.
 */
export async function makeQueries(places: Places): Promise<Asked[]> {
  const random = seeded(1);
  const pick = <T>(values: T[]) =>
    values[Math.floor(random() * values.length)]!;
  const away = () => (random() * 2 - 1) * AWAY;
  const sample = await places.sample(QUERIES);
  return sample.map(({ lat, lng }) => {
    const category = random() < 0.5 ? pick(sample).category : null;
    return {
      lat: Math.min(Math.max(lat + away(), -90), 90),
      lng: Math.min(Math.max(lng + away(), -180), 180),
      radius: pick(RADII),
      category: category === UNCATEGORIZED ? null : category,
    };
  });
}

export function pathOf({ lat, lng, radius, category }: Asked): string {
  const values = new URLSearchParams({
    lat: lat.toFixed(6),
    lng: lng.toFixed(6),
    radius: String(radius),
    limit: String(LIMIT),
    ...(category !== null && { category }),
  });
  return `/places/nearby?${values}`;
}
