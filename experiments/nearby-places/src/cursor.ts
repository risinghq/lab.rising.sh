import type { Position } from "./nearest";
import type { Query } from "./search";

/** The questions that must stay the same from one page to the next. */
type Asked = Pick<Query, "center" | "radius" | "category">;

const key = ({ center, radius, category }: Asked) =>
  [center.lat, center.lng, radius, category].join();

/** Where the next page starts, tied to the search that made it. */
export const writeCursor = (asked: Asked, { distance, id }: Position) =>
  Buffer.from(JSON.stringify([distance, id, key(asked)])).toString("base64url");

/** Null when the text is not a cursor, or belongs to another search. */
export function readCursor(text: string, asked: Asked): Position | null {
  try {
    const [distance, id, from] = JSON.parse(
      Buffer.from(text, "base64url").toString(),
    );
    const valid =
      Number.isFinite(distance) && Number.isInteger(id) && from === key(asked);
    return valid ? { distance, id } : null;
  } catch {
    return null;
  }
}
