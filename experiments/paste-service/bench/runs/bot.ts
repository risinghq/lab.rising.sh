import { pinned } from "@lab/bench-kit/machine";
import { Servers } from "@lab/bench-kit/servers";
import { fileURLToPath } from "node:url";
import type { BotResult, BotSettings } from "../bot";
import type { Lab } from "../lab";
import { PASTES, SECONDS } from "../settings";

const PORT = 18_080;
const CONNECTIONS = 4;
const WORKERS = 32;
const PROGRAM = fileURLToPath(new URL("../bot.ts", import.meta.url));
const START_DELAY_MS = 300;

/** A bot on one machine, against links that count up and against links nobody can guess. */
export async function bot(lab: Lab) {
  await lab.ensureFilled();
  await lab.sql.inline.unsafe("CREATE INDEX IF NOT EXISTS pastes_n ON pastes (n)");
  const servers = await Servers.start({
    main: new URL("../../src/server.ts", import.meta.url),
    processes: lab.cpus.app.length,
    cpus: lab.cpus.app,
    settings: { port: PORT, database: lab.url("inline"), connections: CONNECTIONS },
  });
  try {
    const counted = await attack(lab, "count");
    const guessed = await attack(lab, "guess");
    const read = counted.statuses[200] ?? 0;
    return {
      counting: {
        ...counted,
        readsPerSecond: Math.round(read / SECONDS),
        megabytesPerSecond: Number((counted.bytes / SECONDS / 1e6).toFixed(1)),
        secondsForADay: Math.round(PASTES / (sum(counted.statuses) / SECONDS)),
      },
      guessing: { ...guessed, guessesPerSecond: Math.round(sum(guessed.statuses) / SECONDS) },
    };
  } finally {
    await servers.stop();
  }
}

async function attack(lab: Lab, mode: BotSettings["mode"]) {
  const cpus = lab.cpus.load;
  const bots = cpus.map((cpu, index) => {
    const settings: BotSettings = {
      base: `http://127.0.0.1:${PORT}`,
      mode,
      first: index,
      stride: cpus.length,
      workers: WORKERS,
      seconds: SECONDS,
    };
    const ready = Promise.withResolvers<void>();
    const result = Promise.withResolvers<BotResult>();
    const process = Bun.spawn(pinned([cpu], [globalThis.process.execPath, PROGRAM, JSON.stringify(settings)]), {
      stdout: "inherit",
      stderr: "inherit",
      ipc: (message) => (message === "ready" ? ready.resolve() : result.resolve(message)),
      onExit: (_, code) => {
        if (code) result.reject(new Error(`A bot ended with ${code}`));
      },
    });
    return { process, ready: ready.promise, result: result.promise };
  });
  await Promise.all(bots.map(({ ready }) => ready));
  const startAt = Date.now() + START_DELAY_MS;
  for (const { process } of bots) process.send(startAt);
  const results = await Promise.all(bots.map(({ result }) => result));
  const statuses: Record<number, number> = {};
  let bytes = 0;
  for (const result of results) {
    bytes += result.bytes;
    for (const [status, count] of Object.entries(result.statuses)) statuses[Number(status)] = (statuses[Number(status)] ?? 0) + count;
  }
  return { processes: cpus.length, workers: WORKERS, statuses, bytes };
}

const sum = (statuses: Record<number, number>) => Object.values(statuses).reduce((a, b) => a + b, 0);
