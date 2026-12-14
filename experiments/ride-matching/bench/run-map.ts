/** One map process: it hears every position, holds the index and finds drivers. Someone may kill it. */
import { SQL } from "bun";
import { Matcher } from "../src/matcher";
import { Positions, type PositionsOptions } from "../src/positions";
import { Rides, type Seconds } from "../src/rides";
import { RidesWithTimers } from "./rides-with-timers";
import { BYTES_A_POSITION } from "./wire";

export interface MapSettings {
  database: string;
  port: number;
  map: PositionsOptions;
  seconds: Seconds;
  /** It finds no drivers in this time after its first position, because it does not know them all. */
  readyAfterMs: number;
  /** The way that the runs compare with ours. */
  timersInTheServer: boolean;
}

const LOOK_EACH_MS = 50;

const settings: MapSettings = JSON.parse(Bun.env.SETTINGS!);
const sql = new SQL(settings.database, { max: 16 });
await sql`SELECT 1`;
const positions = new Positions(settings.map);
let firstPositionAt = Infinity;

const server = Bun.serve({
  port: settings.port,
  hostname: "127.0.0.1",
  fetch: (request, server) => (server.upgrade(request) ? undefined : new Response(null, { status: 426 })),
  websocket: {
    open: (socket) => void socket.subscribe("phones"),
    message(_, message) {
      const now = Date.now();
      if (firstPositionAt === Infinity) firstPositionAt = now;
      const { buffer, byteOffset, byteLength } = message as Buffer;
      const view = new DataView(buffer, byteOffset, byteLength);
      for (let at = 0; at < byteLength; at += BYTES_A_POSITION) {
        const driverAndFree = view.getUint32(at, true);
        positions.put(driverAndFree >>> 1, view.getFloat32(at + 4, true), view.getFloat32(at + 8, true), (driverAndFree & 1) === 1, now);
      }
    },
  },
});

const matcher = new Matcher({
  rides: settings.timersInTheServer ? new RidesWithTimers(sql, settings.seconds) : new Rides(sql, settings.seconds),
  positions,
  // A road service that takes a moment and does not agree with the straight line.
  async byRoad(_, near) {
    await Bun.sleep(5 + Math.random() * 15);
    return near
      .map((driver) => ({ driver, seconds: driver.metres * (1 + Math.random()) }))
      .sort((a, b) => a.seconds - b.seconds)
      .map(({ driver }) => driver);
  },
  tell: (driver, ride) => void server.publish("phones", JSON.stringify({ driver, ride })),
});

process.send!("ready");
for (;;) {
  const ready = Date.now() - firstPositionAt >= settings.readyAfterMs;
  if (!ready || (await matcher.look()) === 0) await Bun.sleep(LOOK_EACH_MS);
}
