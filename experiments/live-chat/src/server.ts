/** One chat server of a live stream. Several share a port; Redis gives each of them every change. */
import { RedisClient } from "bun";
import { CHANNEL, COUNTS } from "./protocol";
import { Room, type RoomOptions } from "./room";

export interface ServerSettings extends RoomOptions {
  redis: string;
  port: number;
}

const settings: ServerSettings = JSON.parse(Bun.env.SETTINGS!);
const room = new Room(settings);
const publisher = new RedisClient(settings.redis);
const listener = new RedisClient(settings.redis);
await listener.subscribe(CHANNEL, (change) => room.take(JSON.parse(change)));

let closed = 0;
setInterval(() => {
  const counts = { skipped: room.skipped, closed };
  room.skipped = closed = 0;
  for (const [name, count] of Object.entries(counts))
    if (count) void publisher.hincrby(COUNTS, name, count);
}, 1000);

const MB = 2 ** 20;

Bun.serve({
  port: settings.port,
  reusePort: true,
  async fetch(request, server) {
    const { pathname } = new URL(request.url);
    if (pathname === "/watch") {
      return server.upgrade(request, { data: undefined })
        ? undefined
        : new Response("Upgrade needed", { status: 426 });
    }
    if (pathname === "/changes" && request.method === "POST") {
      await publisher.publish(CHANNEL, await request.text());
      return new Response(null, { status: 204 });
    }
    return new Response("Not found", { status: 404 });
  },
  websocket: {
    // A viewer only listens, so it may stay silent for the whole stream.
    idleTimeout: 0,
    sendPings: false,
    // 0 has no limit: "keep" holds whatever a viewer cannot take yet.
    backpressureLimit: settings.slow === "cut" ? settings.slowBytes : settings.slow === "keep" ? 0 : 64 * MB,
    closeOnBackpressureLimit: settings.slow === "cut",
    open: (viewer) => void room.viewers.add(viewer),
    close: (viewer) => {
      room.viewers.delete(viewer);
      closed++;
    },
    message: () => {},
  },
});
process.send?.("ready");
