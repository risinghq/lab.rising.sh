import type { Lab } from "../lab";
import { CHUNKERS, RELEASES } from "../settings";

/** Bytes the server stores to keep every release, with each part stored once across all files. */
export async function history(lab: Lab) {
  const copies = [];
  for (const version of RELEASES) copies.push((await lab.packed(version)).length);
  const stored: Record<string, number> = {};
  for (const chunker of CHUNKERS) {
    const unique = new Map<string, number>();
    for (const version of RELEASES) for (const part of await lab.parts(version, chunker)) unique.set(part.hash, part.length);
    stored[chunker.name] = [...unique.values()].reduce((sum, length) => sum + length, 0);
  }
  return { releases: RELEASES.length, fullCopies: copies.reduce((sum, bytes) => sum + bytes, 0), stored };
}
