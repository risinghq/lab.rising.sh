import { type Shares, shares } from "@lab/bench-kit/machine";
import { Servers } from "@lab/bench-kit/servers";
import { mkdirSync } from "node:fs";
import type { Settings } from "../src/settings";
import { SeededPostgres } from "./postgres";
import type { Popularity } from "./seed-posts";
import { PORT, SECRET } from "./server-address";
import { copySqlite, seedSqlite } from "./sqlite";

/** A server to measure: its settings, its size, and the posts it starts with. */
export interface Design extends Pick<
  Settings,
  "likes" | "encoding" | "keepMs"
> {
  store: "postgres" | "sqlite";
  processes: number;
  popularity: Popularity;
}

const MAIN = new URL("../src/main.ts", import.meta.url);
/** Connections to Postgres, shared out over the server's processes. */
const CONNECTIONS = 64;

/** The machine, and the seeded databases that every probe starts from. */
export class Lab {
  private constructor(
    readonly cpus: Shares,
    readonly postgres: SeededPostgres,
    private readonly directory: string,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const postgres = await SeededPostgres.start(
      `${directory}/postgres`,
      cpus.postgres,
    );
    const lab = new Lab(cpus, postgres, directory);
    for (const popularity of ["fresh", "popular"] as const)
      await postgres.seed(popularity);
    seedSqlite(lab.seededFile, "popular");
    return lab;
  }

  /** Starts the server on a fresh copy of its data. SQLite gets one CPU, as on a small machine. */
  async start({
    store,
    popularity,
    processes,
    ...design
  }: Design): Promise<Servers> {
    const sqlite = store === "sqlite";
    const settings: Settings = {
      ...design,
      port: PORT,
      secret: SECRET,
      connections: CONNECTIONS / processes,
      database: sqlite
        ? copySqlite(this.seededFile, `${this.directory}/run.sqlite`)
        : await this.postgres.copy(popularity),
    };
    return Servers.start({
      main: MAIN,
      processes,
      cpus: sqlite ? this.cpus.app.slice(0, 1) : this.cpus.app,
      settings,
    });
  }

  close(): Promise<void> {
    return this.postgres.server.stop();
  }

  private get seededFile(): string {
    return `${this.directory}/seeded.sqlite`;
  }
}
