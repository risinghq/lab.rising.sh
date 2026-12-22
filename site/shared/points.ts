// Speech turned into the short points of a written answer. The page and the
// Worker share this, so it must stay free of Astro, DOM and Worker imports.

export interface PointsRequest {
  /** The answer before the reader spoke. */
  answer: string;
  /** What they said. */
  speech: string;
}

export interface PointsReply {
  /** The answer with the speech worked in. Absent when the exact words serve better. */
  answer?: string;
}
