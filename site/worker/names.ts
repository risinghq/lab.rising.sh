// How a part of a diagram is named when the name comes from the reader's words.

import { cleanName, keyOf } from "../shared/diagram.ts";
import { MAX_NAME } from "../shared/draw.ts";
import { isQuoted } from "./words.ts";

/**
 * The name a part goes by, or undefined when the reader never wrote it. The
 * first use of a name sets how it is written, and `names` keeps that.
 */
export function nameOf(
  name: string,
  names: Map<string, string>,
  words: string,
): string | undefined {
  const key = keyOf(name);
  const known = names.get(key);
  if (known) return known;
  if (!key || key.length > MAX_NAME || !isQuoted(name, words)) return undefined;
  const clean = cleanName(name);
  // A name with a capital, such as "iOS app", is already as the reader wants it.
  const written = clean === key ? clean[0]!.toUpperCase() + clean.slice(1) : clean;
  names.set(key, written);
  return written;
}
