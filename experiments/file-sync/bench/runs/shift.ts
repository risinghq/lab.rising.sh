import { type Lab, cutWith, sent } from "../lab";
import { CHUNKERS, EDIT, RELEASES } from "../settings";

/** Bytes an upload sends after a few bytes are added or changed in one place of one large file. */
export async function shift(lab: Lab) {
  const file = await lab.packed(RELEASES[0]!);
  const word = new TextEncoder().encode(EDIT);
  const middle = Math.floor(file.length / 2);
  const changed = Uint8Array.from(file);
  changed.set(word, middle);
  const edits: Record<string, Uint8Array> = {
    "added at the start": Buffer.concat([word, file]),
    "added in the middle": Buffer.concat([file.subarray(0, middle), word, file.subarray(middle)]),
    "changed in the middle": changed,
    "added at the end": Buffer.concat([file, word]),
  };
  const out: Record<string, Record<string, number>> = {};
  for (const chunker of CHUNKERS) {
    const before = cutWith(file, chunker);
    for (const [edit, after] of Object.entries(edits)) (out[edit] ??= {})[chunker.name] = sent(before, cutWith(after, chunker));
  }
  return { bytes: file.length, edits: out };
}
