import { fileURLToPath } from "node:url";
import { pinned } from "./machine";

export interface ServersOptions {
  /** The program. It sends one message to its parent when it listens. */
  main: URL;
  processes: number;
  cpus: number[];
  /** Reaches the program as JSON in `SETTINGS`. */
  settings: object;
}

/** Processes of one program, which share a port. */
export class Servers {
  private constructor(private readonly running: Bun.Subprocess[]) {}

  static async start({
    main,
    processes,
    cpus,
    settings,
  }: ServersOptions): Promise<Servers> {
    const command = pinned(cpus, [process.execPath, fileURLToPath(main)]);
    const env = {
      ...Bun.env,
      NODE_ENV: "production",
      SETTINGS: JSON.stringify(settings),
    };
    const started = Array.from({ length: processes }, () =>
      start(command, env),
    );
    const servers = new Servers(started.map(({ process }) => process));
    await Promise.all(started.map(({ listening }) => listening));
    return servers;
  }

  get pids(): number[] {
    return this.running.map(({ pid }) => pid);
  }

  async stop(): Promise<void> {
    for (const process of this.running) process.kill("SIGKILL");
    await Promise.all(this.running.map(({ exited }) => exited));
  }
}

function start(command: string[], env: NodeJS.ProcessEnv) {
  const listening = Promise.withResolvers<void>();
  const process = Bun.spawn(command, {
    env,
    stdout: "inherit",
    stderr: "inherit",
    ipc: () => listening.resolve(),
    onExit: () =>
      listening.reject(new Error("A server process ended before it listened")),
  });
  return { process, listening: listening.promise };
}
