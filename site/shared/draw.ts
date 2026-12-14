// Arrows read from the reader's own sentences. The page and the Worker share
// this, so it must stay free of Astro, DOM and Worker imports.

import type { Edge } from "./diagram.ts";

export interface DrawRequest {
  /** The words to read. */
  answer: string;
  /** The diagram so far, earlier steps first. Its parts keep their names. */
  diagram: string;
}

/** An arrow, with the words of the reader that say it. */
export interface SaidArrow extends Edge {
  quote: string;
}

export interface DrawReply {
  arrows: SaidArrow[];
}

/** The longest answer to read, in characters. */
export const MAX_WORDS = 8000;

/** The most arrows of one reading. More than this does not fit a screen. */
export const MAX_ARROWS = 12;

/** The longest name of a part, in characters. */
export const MAX_NAME = 60;
