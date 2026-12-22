/**
 * Plays the film on every 3G trip at once, with four rules for the size of
 * the next piece: always the top rung, always the lowest, the last three
 * speeds measured, and how full the buffer is.
 */
import { pinned } from "@lab/bench-kit/machine";
import { fileURLToPath } from "node:url";
import { Link } from "../../src/trace";
import type { Rule } from "../../src/player";
import { round, type Lab } from "../lab";
import { BUFFER_SECONDS, FILM_SECONDS, LEAVE_SECONDS, RTT_MS, SEGMENT_SECONDS } from "../settings";

const RULES: Rule[] = ["top", "lowest", "throughput", "buffer"];
const PORT = 18_090;
const PLAYER = fileURLToPath(new URL("../../src/player.ts", import.meta.url));

export async function abr(lab: Lab) {
  const { rungs, encodeSeconds } = await lab.ladder();
  const server = await lab.server(PORT);
  const trips = `${lab.directory}/trips.json`;
  try {
    const started = performance.now();
    const seen = await Promise.all(
      RULES.map((rule) =>
        play(lab, {
          port: PORT,
          rule,
          kbps: rungs.map(({ kbps }) => kbps),
          names: rungs.map(({ name }) => name),
          filmSeconds: FILM_SECONDS,
          leaveSeconds: LEAVE_SECONDS,
          pieceSeconds: SEGMENT_SECONDS,
          bufferSeconds: BUFFER_SECONDS,
          rttMs: RTT_MS,
          trips,
        }),
      ),
    );
    const rules = Object.fromEntries(RULES.map((rule, i) => [rule, summary(seen[i]!)]));
    return {
      seconds: round((performance.now() - started) / 1000),
      trips: lab.traces.map(({ name, steps }) => ({ name, meanKbps: Math.round(new Link(steps).meanKbps) })),
      ladder: rungs.map(({ name, kbps, pieces }) => ({
        name,
        kbps,
        pieces: pieces.length,
        actualKbps: Math.round((pieces.reduce((sum, bytes) => sum + bytes, 0) * 8) / FILM_SECONDS / 1000),
        largestPieceKbps: Math.round((Math.max(...pieces) * 8) / SEGMENT_SECONDS / 1000),
        encode: encodeSeconds[name],
      })),
      rules,
      sessions: Object.fromEntries(RULES.map((rule, i) => [rule, seen[i]])),
    };
  } finally {
    await server.stop();
  }
}

type Seen = {
  stallSeconds: number;
  stalls: number;
  startupSeconds: number;
  meanKbps: number;
  switches: number;
  watchedSeconds: number;
  left: boolean;
  pacing: number;
};

async function play(lab: Lab, settings: object): Promise<Seen[]> {
  const child = Bun.spawn(pinned(lab.cpus.load, [process.execPath, PLAYER]), {
    env: { ...Bun.env, SETTINGS: JSON.stringify(settings) },
    stdout: "pipe",
    stderr: "inherit",
  });
  const [code, out] = await Promise.all([child.exited, new Response(child.stdout).text()]);
  if (code !== 0) throw new Error(`A player ended with ${code}`);
  return JSON.parse(out.trim().split("\n").at(-1)!);
}

function summary(seen: Seen[]) {
  const mean = (pick: (one: Seen) => number) => round(seen.reduce((sum, one) => sum + pick(one), 0) / seen.length);
  const sorted = (pick: (one: Seen) => number) => seen.map(pick).toSorted((a, b) => a - b);
  return {
    trips: seen.length,
    tripsWithStalls: seen.filter(({ stalls }) => stalls > 0).length,
    tripsLeft: seen.filter(({ left }) => left).length,
    meanWatchedSeconds: mean(({ watchedSeconds }) => watchedSeconds),
    meanStallSeconds: mean(({ stallSeconds }) => stallSeconds),
    worstStallSeconds: Math.max(...seen.map(({ stallSeconds }) => stallSeconds)),
    medianStartupSeconds: sorted(({ startupSeconds }) => startupSeconds)[Math.floor(seen.length / 2)]!,
    meanKbps: Math.round(mean(({ meanKbps }) => meanKbps)),
    meanSwitches: mean(({ switches }) => switches),
    pacing: { lowest: Math.min(...seen.map(({ pacing }) => pacing)), highest: Math.max(...seen.map(({ pacing }) => pacing)) },
  };
}
