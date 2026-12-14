/** One server. SIGTERM sends its apps to the others before it ends. */
import { ChatServer, type ServerOptions } from "./server";

export interface ServerSettings extends ServerOptions {
  /** Apps that a server sends away each second before a restart. */
  drainPerSecond: number;
}

const { drainPerSecond, ...options }: ServerSettings = JSON.parse(Bun.env.SETTINGS!);
const server = await ChatServer.open(options);
process.once("SIGTERM", async () => {
  await server.drain(drainPerSecond);
  process.exit(0);
});
process.send?.("ready");
