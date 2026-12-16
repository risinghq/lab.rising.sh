import { Histogram } from "@lab/bench-kit/histogram";
import { PostgresServer } from "@lab/bench-kit/postgres-server";
import { SQL } from "bun";
import { Book, fillsFor } from "../../src/book";
import { ADD, CANCEL, streamOf } from "../../src/stream";
import type { Lab } from "../lab";
import { CONNECTIONS, DURABLE_ORDERS } from "../settings";

/**
 * One matcher, and each order kept in Postgres before its sender hears back:
 * the order and its trades in one transaction. More connections let commits
 * of later orders wait on the disk together.
 */
export async function database(lab: Lab) {
  const stream = streamOf(lab.stocks[0]!.stream);
  const events = Math.min(DURABLE_ORDERS, stream.count);
  const server = await PostgresServer.start({
    directory: `${lab.directory}/postgres`,
    cpus: lab.cpus.postgres,
    config: { shared_buffers: "1GB", max_wal_size: "8GB", max_connections: 100 },
  });
  try {
    const rows = [];
    for (const connections of CONNECTIONS) {
      const sql = new SQL(server.url("postgres"), { max: connections });
      try {
        await createTables(sql);
        rows.push({ connections, ...(await keepAll(sql, stream, events, connections)) });
      } finally {
        await sql.close();
      }
    }
    return { symbol: stream.symbol, events, rows };
  } finally {
    await server.stop();
  }
}

async function createTables(sql: SQL): Promise<void> {
  await sql`DROP TABLE IF EXISTS events, trades`;
  await sql`CREATE TABLE events (event int PRIMARY KEY, id int NOT NULL, kind smallint NOT NULL, buys boolean NOT NULL, price int NOT NULL, shares int NOT NULL, rest int NOT NULL)`;
  await sql`CREATE TABLE trades (event int NOT NULL, resting int NOT NULL, shares int NOT NULL, price int NOT NULL)`;
}

/**
 * Each connection takes the next order, matches it and commits it. Matching
 * runs between awaits, so orders match in the exchange's sequence.
 */
async function keepAll(sql: SQL, stream: ReturnType<typeof streamOf>, events: number, connections: number) {
  const book = Book.create(stream.ids);
  const fills = fillsFor(stream.ids);
  const { kind, id, buys, price, shares } = stream;
  const latency = new Histogram();
  let next = 0;
  const start = performance.now();
  const connection = async () => {
    while (next < events) {
      const event = next++;
      const matched = performance.now();
      let rest = 0;
      const trades: { event: number; resting: number; shares: number; price: number }[] = [];
      if (kind[event] === CANCEL) book.cancel(id[event]!, shares[event]!);
      else {
        rest = book.submit(id[event]!, buys[event] === 1, price[event]!, shares[event]!, kind[event] === ADD, fills);
        for (let n = 0; n < fills.count; n++) {
          trades.push({ event, resting: fills.order[n]!, shares: fills.shares[n]!, price: fills.price[n]! });
        }
      }
      const row = { event, id: id[event]!, kind: kind[event]!, buys: buys[event] === 1, price: price[event]!, shares: shares[event]!, rest };
      await sql.begin(async (tx) => {
        await tx`INSERT INTO events ${tx(row)}`;
        if (trades.length) await tx`INSERT INTO trades ${tx(trades)}`;
      });
      latency.add(performance.now() - matched);
    }
  };
  await Promise.all(Array.from({ length: connections }, connection));
  const seconds = (performance.now() - start) / 1000;
  return {
    ordersPerSecond: Math.round(events / seconds),
    commitMs: { 0.5: latency.at(0.5), 0.99: latency.at(0.99), 0.999: latency.at(0.999) },
  };
}
