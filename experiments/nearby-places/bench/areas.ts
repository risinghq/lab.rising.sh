import type { Point } from "../src/geo";

/** Crowded and quiet places that the lesson names, as a searcher would stand in them. */
export const CITIES: Record<string, Point> = {
  Singapore: { lat: 1.3, lng: 103.85 },
  Helsinki: { lat: 60.17, lng: 24.94 },
  Tokyo: { lat: 35.69, lng: 139.7 },
  Manhattan: { lat: 40.73, lng: -73.99 },
};
