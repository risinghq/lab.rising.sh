import { contentEnds, sha256 } from "../../src/chunk";
import type { Lab } from "../lab";
import { RELEASES, TRIES } from "../settings";

/** Megabytes a second that one core cuts and hashes. */
export async function speed(lab: Lab) {
  const file = await lab.packed(RELEASES.at(-1)!);
  const rate = (work: () => unknown) => {
    const seconds: number[] = [];
    for (let i = 0; i < TRIES; i++) {
      const started = performance.now();
      work();
      seconds.push((performance.now() - started) / 1000);
    }
    seconds.sort((a, b) => a - b);
    return file.length / 2 ** 20 / seconds[Math.floor(TRIES / 2)]!;
  };
  return {
    bytes: file.length,
    cutMBps: rate(() => contentEnds(file, 64 * 1024)),
    hashMBps: rate(() => sha256(file)),
  };
}
