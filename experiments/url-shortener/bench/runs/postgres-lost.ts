import { flushRedis, startPostgres, stopPostgres } from "../containers";
import { Fleet } from "../fleet";
import { load } from "../load";
import { seeded, zipf } from "../popularity";
import { create, open } from "../requests";
import { longUrl, warmRedis } from "../seed";

/** Postgres stops while half the links, the popular ones, are in Redis. */
export async function postgresStopped(codes: string[]) {
  await flushRedis();
  await warmRedis(codes.slice(0, codes.length / 2));
  const fleet = await Fleet.start();
  await open(fleet.servers, codes.at(-1)!, 0);
  await stopPostgres();

  const pick = zipf(codes.length, seeded(5));
  const opens = await load({
    perSecond: 2000,
    seconds: 10,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, codes[pick()]!, n),
  });
  const creates = await Promise.all(
    fleet.servers.map(async (server) => (await create(server, { url: longUrl("down") })).status),
  );

  await startPostgres();
  const afterwards = await create(fleet.servers[0]!, { url: longUrl("back") });
  await fleet.stop();
  return { opens, creates, createAfterRestart: afterwards.status };
}
