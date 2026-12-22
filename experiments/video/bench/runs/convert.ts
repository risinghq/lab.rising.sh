/**
 * Converts the film to 1280 wide once as one job on every core, then again in
 * pieces of 2, 4 and 10 seconds, one piece at a time on each core. Every
 * encode uses one quality setting, so the bytes show what the cuts cost.
 */
import { mkdirSync, rmSync, statSync } from "node:fs";
import { round, type Lab, type Timed } from "../lab";
import { CRF, FILM_SECONDS, PIECE_SECONDS } from "../settings";

const ENCODE = ["-an", "-vf", "scale=1280:-2", "-c:v", "libx264", "-preset", "fast", "-crf", String(CRF)];

export async function convert(lab: Lab) {
  const folder = `${lab.directory}/convert`;
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });

  const whole = await lab.ffmpeg(lab.allCpus, ["-t", String(FILM_SECONDS)], [...ENCODE, `${folder}/whole.mp4`]);
  const pieces: Record<string, object> = {};
  for (const length of PIECE_SECONDS) pieces[`${length}s`] = await inPieces(lab, folder, length);
  return {
    cores: lab.cores.length,
    filmSeconds: FILM_SECONDS,
    whole: { ...whole, bytes: statSync(`${folder}/whole.mp4`).size },
    pieces,
  };
}

/** Each core takes the next piece when it finishes one, as a farm of one-core machines would. */
async function inPieces(lab: Lab, folder: string, length: number) {
  const count = Math.ceil(FILM_SECONDS / length);
  const times: Timed[] = new Array(count);
  let next = 0;
  let bytes = 0;
  const started = performance.now();
  await Promise.all(
    lab.cores.map(async (core) => {
      while (next < count) {
        const n = next++;
        const file = `${folder}/${length}-${n}.mp4`;
        const seconds = Math.min(length, FILM_SECONDS - n * length);
        times[n] = await lab.ffmpeg(core, ["-ss", String(n * length), "-t", String(seconds)], [...ENCODE, file]);
        bytes += statSync(file).size;
        rmSync(file);
      }
    }),
  );
  const pieceSeconds = times.map(({ seconds }) => seconds);
  return {
    count,
    seconds: round((performance.now() - started) / 1000),
    cpuSeconds: round(times.reduce((sum, { cpuSeconds }) => sum + cpuSeconds, 0)),
    // With a machine for every piece, the film is done when the slowest piece is.
    slowestPieceSeconds: Math.max(...pieceSeconds),
    medianPieceSeconds: pieceSeconds.toSorted((a, b) => a - b)[Math.floor(count / 2)]!,
    bytes,
  };
}
