import { fileURLToPath } from "node:url";
import { Histogram } from "./histogram";
import type { LoaderResult, LoaderSettings } from "./loader";
import { pinned } from "./machine";

/** Time for every process to hear the start. */
const START_DELAY_MS = 200;

export interface LoadOptions<Traffic> extends Omit<
  LoaderSettings<Traffic>,
  "index"
> {
  /** The experiment's program that calls `runLoader`. */
  loader: URL;
  cpus: number[];
}

export interface LoadResult {
  statuses: Record<string, number>;
  latency: Histogram;
  lag: Histogram;
}

interface Loader {
  process: Bun.Subprocess;
  ready: Promise<void>;
  result: Promise<LoaderResult>;
}

/** Load processes, one for each of their CPUs, that act as one. */
export class Load {
  private constructor(private readonly loaders: Loader[]) {}

  /** Starts the processes and opens every connection. */
  static async open<Traffic>({
    loader,
    cpus,
    connections,
    perSecond,
    ...rest
  }: LoadOptions<Traffic>): Promise<Load> {
    const share = {
      connections: Math.ceil(connections / cpus.length),
      perSecond: perSecond / cpus.length,
    };
    const load = new Load(
      cpus.map((cpu, index) =>
        start(loader, cpu, { ...rest, ...share, index }),
      ),
    );
    await Promise.all(load.loaders.map(({ ready }) => ready));
    return load;
  }

  /** Sends the traffic. `startAt` is the wall-clock time it begins. */
  run(): { startAt: number; result: Promise<LoadResult> } {
    const startAt = Date.now() + START_DELAY_MS;
    for (const { process } of this.loaders) process.send(startAt);
    return { startAt, result: this.collect() };
  }

  async close(): Promise<void> {
    for (const { process } of this.loaders) process.kill("SIGKILL");
    await Promise.all(this.loaders.map(({ process }) => process.exited));
  }

  private async collect(): Promise<LoadResult> {
    const all: LoadResult = {
      statuses: {},
      latency: new Histogram(),
      lag: new Histogram(),
    };
    for (const { statuses, latency, lag } of await Promise.all(
      this.loaders.map(({ result }) => result),
    )) {
      all.latency.merge(new Histogram(latency));
      all.lag.merge(new Histogram(lag));
      for (const [status, count] of Object.entries(statuses))
        all.statuses[status] = (all.statuses[status] ?? 0) + count;
    }
    return all;
  }
}

function start(program: URL, cpu: number, settings: LoaderSettings): Loader {
  const ready = Promise.withResolvers<void>();
  const result = Promise.withResolvers<LoaderResult>();
  const command = [process.execPath, fileURLToPath(program)];
  const process_ = Bun.spawn(pinned([cpu], command), {
    env: { ...Bun.env, LOADER: JSON.stringify(settings) },
    stdout: "inherit",
    stderr: "inherit",
    serialization: "json",
    ipc: (message) =>
      message === "ready" ? ready.resolve() : result.resolve(message),
    onExit: (_, code) => {
      const ended = new Error(`A load process ended with code ${code}`);
      ready.reject(ended);
      result.reject(ended);
    },
  });
  // A process that ends early is reported by whoever waits for it.
  ready.promise.catch(() => {});
  result.promise.catch(() => {});
  return { process: process_, ready: ready.promise, result: result.promise };
}
