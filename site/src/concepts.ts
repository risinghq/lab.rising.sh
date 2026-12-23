import type { CollectionEntry } from "astro:content";
import type { Stop } from "./path.ts";

/** The ideas that come back in most designs, in a good order to read them. */
export const START_WITH = [
  "read-through-caching",
  "atomic-check-and-set",
  "queues-and-retries",
  "dependency-failure",
];

/** The stop whose lesson shows a concept: the one it names, or the first that uses it. */
export const shownAt = (path: Stop[], { id, data }: CollectionEntry<"concepts">) =>
  path.findIndex((stop) =>
    data.lesson ? stop.lesson.id === data.lesson : stop.introduces.some((c) => c.id === id),
  );
