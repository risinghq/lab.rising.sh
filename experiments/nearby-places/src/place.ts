/** Degrees times ten million, which is about a centimetre, in a 32-bit integer. */
export type E7 = number;

export const toE7 = (degrees: number): E7 => Math.round(degrees * 1e7);
export const toDegrees = (e7: E7) => e7 / 1e7;

/** What a search needs to know about a place. */
export interface Place {
  id: number;
  latE7: E7;
  lngE7: E7;
  /** The category's position in the snapshot's list of categories. */
  category: number;
  name: string;
}

/** A place as it is now, or null when it is gone. */
export interface Change {
  id: number;
  place: Place | null;
}
