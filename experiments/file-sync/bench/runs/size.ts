import { type Lab, sent } from "../lab";
import { AVERAGES, LIST_ENTRY_BYTES, RELEASES } from "../settings";

/** Smaller parts send fewer bytes, and make every file's list longer. */
export async function size(lab: Lab) {
  const out = [];
  for (const average of AVERAGES) {
    const chunker = { name: `content ${average}`, cut: "content" as const, size: average };
    let sentBytes = 0;
    let parts = 0;
    for (let i = 0; i < RELEASES.length; i++) {
      const cut = await lab.parts(RELEASES[i]!, chunker);
      parts += cut.length;
      if (i) sentBytes += sent(await lab.parts(RELEASES[i - 1]!, chunker), cut);
    }
    const partsPerRelease = parts / RELEASES.length;
    out.push({ average, sent: sentBytes, partsPerRelease, listBytes: partsPerRelease * LIST_ENTRY_BYTES });
  }
  return { updates: RELEASES.length - 1, sizes: out };
}
