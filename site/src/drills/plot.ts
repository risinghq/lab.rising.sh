import type { Line } from "./sim.ts";

/** A line as an SVG path in a box of 100 by 100, with the height of its limit. */
export function plot({ points, limit }: Line): { path: string; limitAt?: number } {
  const most = Math.max(...points, 1);
  // A point far over the limit leaves the box, so the limit itself stays readable.
  const top = limit ? Math.min(Math.max(most, limit.value) * 1.15, limit.value * 4) : most * 1.15;
  const height = (value: number) => 100 - (Math.min(value, top) / top) * 100;
  const path = points
    .map((value, i) => {
      const across = (i / (points.length - 1)) * 100;
      return `${i === 0 ? "M" : "L"}${across.toFixed(2)} ${height(value).toFixed(2)}`;
    })
    .join("");
  return { path, limitAt: limit && height(limit.value) };
}
