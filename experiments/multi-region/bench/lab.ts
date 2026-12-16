import { Link } from "@lab/bench-kit/link";
import { shares, type Shares } from "@lab/bench-kit/machine";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { SQL } from "bun";
import { mkdirSync } from "node:fs";
import { Witness } from "../src/lease";
import { DISTANCE, ROUND_TRIP_MS, SPLIT } from "./settings";

const DATABASE = "shop";
const SCHEMA = new URL("../src/schema.sql", import.meta.url);
const SELLERS = 500;

export type Place = "virginia" | "iowa" | "tokyo";
export type Copy = "iowa" | "tokyo";
type Route = keyof typeof ROUND_TRIP_MS;

const PORT = {
  virginia: 15433,
  iowa: 15434,
  tokyo: 15435,
  witness: 15600,
};
const LINK_PORT: Record<Route, number> = {
  iowaToVirginia: 15501,
  tokyoToVirginia: 15502,
  virginiaToAmsterdam: 15503,
  iowaToAmsterdam: 15504,
};

/**
 * The shop's database in Virginia, a streaming copy of it in Iowa and in Tokyo,
 * and a witness in Amsterdam. Each copy reaches Virginia over a link with the
 * real round trip, and its app traffic takes the same link, so one cut parts
 * two places entirely.
 */
class World {
  constructor(
    readonly virginia: PostgresServer,
    readonly copies: Record<Copy, PostgresServer>,
    readonly links: Record<Route, Link>,
    readonly witness: Bun.Server<undefined>,
    readonly sql: SQL,
  ) {}

  async close(): Promise<void> {
    await Promise.all(Object.values(this.links).map((link) => link.heal()));
    await this.sql.close();
    await Promise.all(Object.values(this.copies).map((copy) => copy.stop()));
    await this.virginia.stop();
    await Promise.all(Object.values(this.links).map((link) => link.stop()));
    await this.witness.stop(true);
  }
}

export class Lab {
  private current: World | null = null;

  private constructor(
    readonly directory: string,
    readonly cpus: Shares,
  ) {}

  static async open(directory: string): Promise<Lab> {
    mkdirSync(directory, { recursive: true });
    const lab = new Lab(directory, shares());
    await lab.fresh();
    return lab;
  }

  private get world(): World {
    if (!this.current) throw new Error("The lab is closed");
    return this.current;
  }

  /** A pool of connections to Virginia's database, local to Virginia. */
  get sql(): SQL {
    return this.world.sql;
  }

  /** Throws the old places away and builds them again, as a run that promotes a copy needs. */
  async fresh(): Promise<void> {
    await this.current?.close();
    this.current = null;
    this.current = await build(this.directory, this.cpus);
  }

  /** Virginia's database as an app in this place reaches it. */
  virginiaUrl(from: Place): string {
    const port = from === "virginia" ? PORT.virginia : LINK_PORT[`${from}ToVirginia`];
    return `postgres://postgres@127.0.0.1:${port}/${DATABASE}`;
  }

  /** The copy, as an app in its own place reaches it. */
  copyUrl(copy: Copy): string {
    return this.world.copies[copy].url(DATABASE);
  }

  /** Which copies Virginia waits for before it says a commit is done. */
  async waitFor(standbys: string): Promise<void> {
    await this.sql.unsafe(`ALTER SYSTEM SET synchronous_standby_names = '${standbys}'`);
    await this.sql`SELECT pg_reload_conf()`;
    // The reload reaches the other processes a moment after the call returns.
    await Bun.sleep(500);
  }

  /** Turns the copy into a database that takes writes, and says how long that took. */
  async promote(copy: Copy): Promise<number> {
    const started = performance.now();
    await this.world.copies[copy].query(DATABASE, (sql) => sql`SELECT pg_promote(true, 60)`);
    return performance.now() - started;
  }

  async cut(...routes: Route[]): Promise<void> {
    await Promise.all(routes.map((route) => this.world.links[route].cut()));
  }

  /**
   * Asks the witness for the lease, over the link from this place. Null when
   * another place holds it, and "no answer" when the link is down.
   */
  async askWitness(from: "virginia" | "iowa"): Promise<number | null | "no answer"> {
    const port = LINK_PORT[`${from}ToAmsterdam`];
    try {
      const answer = await fetch(`http://127.0.0.1:${port}/lease?region=${from}`, {
        method: "POST",
        signal: AbortSignal.timeout(SPLIT.checkTimeoutMs),
      });
      return answer.ok ? Number(await answer.text()) : null;
    } catch {
      return "no answer";
    }
  }

  async close(): Promise<void> {
    await this.current?.close();
    this.current = null;
  }
}

async function build(directory: string, cpus: Shares): Promise<World> {
  const config = {
    shared_buffers: Bun.env.SHARED_BUFFERS ?? "1GB",
    max_connections: 200,
    max_wal_size: "8GB",
  };
  const virginia = await PostgresServer.start({
    directory: `${directory}/virginia`,
    port: PORT.virginia,
    cpus: cpus.postgres,
    config: { ...config, cluster_name: "virginia" },
  });
  await virginia.query("postgres", (sql) => sql.unsafe(`CREATE DATABASE ${DATABASE}`));
  const sql = new SQL(virginia.url(DATABASE), { max: 16 });
  await sql.unsafe(await Bun.file(SCHEMA).text());
  await fill(sql);

  const linkTo = (route: Route, target: number) =>
    Link.start({ target, port: LINK_PORT[route], roundTripMs: ROUND_TRIP_MS[route], cpus: cpus.load });
  const links = {
    iowaToVirginia: await linkTo("iowaToVirginia", PORT.virginia),
    tokyoToVirginia: await linkTo("tokyoToVirginia", PORT.virginia),
    virginiaToAmsterdam: await linkTo("virginiaToAmsterdam", PORT.witness),
    iowaToAmsterdam: await linkTo("iowaToAmsterdam", PORT.witness),
  };
  const copyIn = (copy: Copy) =>
    PostgresServer.start({
      directory: `${directory}/${copy}`,
      port: PORT[copy],
      cpus: cpus.app,
      // A copy that names no application in its connection string goes by its cluster name.
      config: { ...config, cluster_name: copy },
      copyOf: { port: LINK_PORT[`${copy}ToVirginia`] },
    });
  const copies = { iowa: await copyIn("iowa"), tokyo: await copyIn("tokyo") };
  await streaming(sql, ["iowa", "tokyo"]);

  const witness = new Witness(SPLIT.leaseMs);
  const server = Bun.serve({
    port: PORT.witness,
    hostname: "127.0.0.1",
    fetch(request) {
      const region = new URL(request.url).searchParams.get("region") ?? "";
      const until = witness.ask(region, Date.now());
      return until === null ? new Response("held", { status: 409 }) : new Response(String(until));
    },
  });
  return new World(virginia, copies, links, server, sql);
}

async function streaming(sql: SQL, copies: Copy[]): Promise<void> {
  for (let attempt = 0; attempt < 120; attempt++) {
    const rows = await sql`SELECT application_name FROM pg_stat_replication WHERE state = 'streaming'`;
    const names = rows.map((row: { application_name: string }) => row.application_name);
    if (copies.every((copy) => names.includes(copy))) return;
    await Bun.sleep(250);
  }
  throw new Error("The copies did not start streaming");
}

/** Products with sellers and reviews, and a stock of the items the split run sells. */
async function fill(sql: SQL): Promise<void> {
  const { products, reviewsPerProduct } = DISTANCE;
  await sql`INSERT INTO sellers SELECT id, 'seller ' || id FROM generate_series(1, ${SELLERS}::int) id`;
  await sql`
    INSERT INTO products
    SELECT id, 'product ' || id, 5 + (id * 37) % 200, 1 + id % ${SELLERS}::int
    FROM generate_series(1, ${products}::int) id`;
  await sql`
    INSERT INTO reviews
    SELECT p, n, 1 + (p * 7 + n) % 5, repeat('fits well, arrived on time ', 4)
    FROM generate_series(1, ${products}::int) p, generate_series(1, ${reviewsPerProduct}::int) n`;
  await sql`INSERT INTO stock SELECT item, ${SPLIT.unitsPerItem}::int FROM generate_series(1, ${SPLIT.items}::int) item`;
  await sql`VACUUM ANALYZE`;
}
