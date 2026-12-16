import { measure } from "@lab/bench-kit/sittings";
import type { RoomOptions, Slow } from "../src/room";
import { Lab } from "./lab";
import { watch } from "./stream";

const DIRECTORY = `${Bun.env.BENCH_DIR ?? "/var/tmp"}/live-chat-bench`;
const VIEWERS = Number(Bun.env.VIEWERS ?? 20_000);
const SECONDS = Number(Bun.env.SECONDS ?? 20);
const CONNECTS_PER_SECOND = 4000;
const MB = 2 ** 20;

const room = (changed: Partial<RoomOptions>): RoomOptions => ({
  bundleMs: 500,
  perViewerPerSecond: 0,
  slow: "skip",
  slowBytes: MB,
  ...changed,
});

const audience = (viewers: number, slow = 0) => ({ viewers, slow, perSecond: CONNECTS_PER_SECOND });

/** Each line on its own frame, against one frame each half second, as the chat gets busier. */
async function fanout(lab: Lab) {
  const results: Record<string, Record<string, unknown>> = {};
  for (const perSecond of [10, 50, 200]) {
    const stream = { perSecond, seconds: SECONDS };
    results[perSecond] = {
      eachLine: await watch(lab, room({ bundleMs: 0 }), audience(VIEWERS), stream),
      bundled: await watch(lab, room({}), audience(VIEWERS), stream),
    };
  }
  return results;
}

/** A chat of 1,500 lines a second, with all of them, or with a sample of 50 or 10 a second. */
async function sample(lab: Lab) {
  const results: Record<string, unknown> = {};
  for (const perViewerPerSecond of [0, 50, 10]) {
    results[perViewerPerSecond || "all"] = await watch(
      lab,
      room({ perViewerPerSecond }),
      audience(VIEWERS / 4),
      { perSecond: 1500, seconds: SECONDS },
    );
  }
  return results;
}

/** 200 viewers who take nothing, among the others, and what each way of treating them costs. The kernel holds the first megabytes, so this run is longer. */
async function slow(lab: Lab) {
  const results: Record<string, unknown> = {};
  for (const way of ["keep", "skip", "cut"] satisfies Slow[]) {
    results[way] = await watch(lab, room({ slow: way }), audience(VIEWERS / 4, 200), {
      perSecond: 1500,
      seconds: SECONDS * 3,
    });
  }
  return results;
}

const lab = await Lab.open(DIRECTORY);
try {
  await measure({
    lab,
    runs: { fanout, sample, slow },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "../results.json", import.meta.url),
    about: { share: lab.cpus, viewers: VIEWERS, seconds: SECONDS },
  });
} finally {
  await lab.close();
}
process.exit(0);
