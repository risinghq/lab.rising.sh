import { type Lab, hashOf, sent } from "../lab";
import { CHUNKERS, RELEASES } from "../settings";

/** Bytes an upload sends from one real release to the next, for each way to cut. */
export async function releases(lab: Lab) {
  const pairs = [];
  for (let i = 1; i < RELEASES.length; i++) {
    const [from, to] = [RELEASES[i - 1]!, RELEASES[i]!];
    const before = new Map((await lab.files(from)).map((file) => [file.path, hashOf(file)]));
    const after = await lab.files(to);
    const changed = after.filter((file) => before.get(file.path) !== hashOf(file));
    const bySize: Record<string, number> = {};
    for (const chunker of CHUNKERS) bySize[chunker.name] = sent(await lab.parts(from, chunker), await lab.parts(to, chunker));
    pairs.push({
      from,
      to,
      bytes: (await lab.packed(to)).length,
      files: after.length,
      changedFiles: changed.length,
      changedFileBytes: changed.reduce((sum, file) => sum + file.bytes.length, 0),
      sent: bySize,
    });
  }
  return { pairs };
}
