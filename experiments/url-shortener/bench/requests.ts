import type { Server } from "../src/server";
import { ORIGIN } from "./fleet";

/** Request number `n` goes to the next server in turn, as a balancer does. */
export async function open(servers: Server[], code: string, n: number): Promise<number> {
  const request = new Request(`${ORIGIN}/${code}`);
  return (await servers[n % servers.length]!.handle(request)).status;
}

export function create(server: Server, body: object): Promise<Response> {
  return server.handle(
    new Request(`${ORIGIN}/urls`, {
      method: "POST",
      headers: { authorization: "creator-1" },
      body: JSON.stringify(body),
    }),
  );
}
