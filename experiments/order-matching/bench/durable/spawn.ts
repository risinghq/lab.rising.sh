import { pinned } from "@lab/bench-kit/machine";

export interface Takeover {
  tookOverAt: number;
  applied: number;
  durable: number;
  trades: number;
  shares: number;
  sum: number;
}

/** The copy, on CPUs of its own as if on another host. With `watch`, `takeover` settles when it takes over. */
export async function spawnFollower(cpus: number[], port: number, journal: string, capacity: number, ids: number, watch: boolean) {
  let ready = () => {};
  const started = new Promise<void>((resolve) => (ready = resolve));
  let tookOver = (_: Takeover) => {};
  const takeover = new Promise<Takeover>((resolve) => (tookOver = resolve));
  const child = Bun.spawn(pinned(cpus, [process.execPath, new URL("./follower.ts", import.meta.url).pathname, `${port}`, journal, `${capacity}`, `${ids}`, watch ? "1" : "0"]), {
    stdio: ["ignore", "inherit", "inherit"],
    ipc: (message) => (message === "ready" ? ready() : tookOver(message)),
  });
  await started;
  return { child, takeover };
}

/** The engine as a process of its own, so that it can be killed. */
export function spawnPrimary(cpus: number[], stream: string, port: number, journal: string, events: number, onMessage: (message: { started?: number; confirmed?: number }) => void) {
  return Bun.spawn(pinned(cpus, [process.execPath, new URL("./primary.ts", import.meta.url).pathname, stream, `${port}`, journal, `${events}`]), {
    stdio: ["ignore", "inherit", "inherit"],
    ipc: onMessage,
  });
}
