import { type Shares, shares } from "@lab/bench-kit/machine";
import { Servers } from "@lab/bench-kit/servers";
import { mkdirSync, rmSync } from "node:fs";
import type { Order } from "../src/search";
import type { Settings } from "../src/settings";
import { Snapshot } from "../src/snapshot";
import { takeSnapshot } from "../src/take-snapshot";
import { FilledPostgres } from "./postgres";
import type { PostgisSettings } from "./postgis";
import type { Form } from "./postgis-search";
import { type Asked, makeQueries } from "./queries";
import { PORT } from "./server-address";
import { Places, type World } from "./world";

const INDEX = new URL("../src/main.ts", import.meta.url);
const POSTGIS = new URL("./postgis.ts", import.meta.url);
/** Connections to PostGIS, shared out over the server's processes. */
const CONNECTIONS = 64;
/** The cell length that the service uses. */
export const GEOHASH_LENGTH = 6;
export const POLL_MS = 1000;
const SLOT = "snapshot";

/** A snapshot of the followed database, and how long it took. */
export interface Taken {
  directory: string;
  seconds: number;
}

/** The machine, the places and the two databases. */
export class Lab {
  private taken: Taken | null = null;

  private constructor(
    readonly cpus: Shares,
    readonly places: Places,
    readonly postgres: FilledPostgres,
    readonly queries: Asked[],
    /** The same searches, for the load. */
    readonly queriesFile: string,
    private readonly directory: string,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const cpus = shares();
    const places = await Places.open(`${directory}/places`);
    const queries = await makeQueries(places);
    const queriesFile = `${directory}/queries.json`;
    await Bun.write(queriesFile, JSON.stringify(queries));
    const postgres = await FilledPostgres.start(
      `${directory}/postgres`,
      cpus.postgres,
      places,
    );
    return new Lab(cpus, places, postgres, queries, queriesFile, directory);
  }

  async openSnapshot(world: World, geohashLength: number): Promise<Snapshot> {
    return Snapshot.open(await this.places.snapshot(world, geohashLength));
  }

  async startIndex(world: World, order: Order): Promise<Servers> {
    const snapshot = await this.places.snapshot(world, GEOHASH_LENGTH);
    return this.startMachine({ snapshot, order, database: null });
  }

  /** Starts the index on the newest snapshot of the followed database, and follows it. */
  async startFollowing(): Promise<Servers> {
    const { directory } = this.taken ?? (await this.takeSnapshot());
    return this.startMachine({
      snapshot: directory,
      order: "nearest",
      database: await this.postgres.followed(),
    });
  }

  async startPostgis(form: Form): Promise<Servers> {
    const database = await this.postgres.postgis();
    await this.postgres.server.query(
      "postgis",
      (sql) =>
        sql`SELECT pg_prewarm(oid) FROM pg_class WHERE relname LIKE 'spots%'`,
    );
    const processes = this.cpus.app.length;
    const settings: PostgisSettings = {
      port: PORT,
      database,
      connections: Math.ceil(CONNECTIONS / processes),
      form,
    };
    return Servers.start({
      main: POSTGIS,
      processes,
      cpus: this.cpus.app,
      settings,
    });
  }

  /** Takes a new snapshot of the followed database, in place of the last one. */
  async takeSnapshot(): Promise<Taken> {
    const database = await this.postgres.followed();
    const directory = `${this.directory}/followed`;
    rmSync(directory, { recursive: true, force: true });
    if (this.taken)
      await this.postgres.server.query(
        "followed",
        (sql) => sql`SELECT pg_drop_replication_slot(${SLOT})`,
      );
    const started = performance.now();
    await takeSnapshot({
      database,
      directory,
      geohashLength: GEOHASH_LENGTH,
      slot: SLOT,
    });
    const seconds = (performance.now() - started) / 1000;
    return (this.taken = { directory, seconds });
  }

  close(): Promise<void> {
    return this.postgres.server.stop();
  }

  private startMachine(
    settings: Pick<Settings, "snapshot" | "order" | "database">,
  ): Promise<Servers> {
    return Servers.start({
      main: INDEX,
      processes: 1,
      cpus: this.cpus.app,
      settings: {
        ...settings,
        port: PORT,
        searchers: this.cpus.app.length,
        pollMs: POLL_MS,
      } satisfies Settings,
    });
  }
}
