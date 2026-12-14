import { cpus } from "node:os";
import { flushRedis, limitPostgres, pauseRedis, resumeRedis, setMaxConnections } from "../containers";
import { Fleet } from "../fleet";
import { load } from "../load";
import { seeded, zipf } from "../popularity";
import { open } from "../requests";
import { warmRedis } from "../seed";

const DEFAULT_MAX_CONNECTIONS = 100;
const ROUNDS = 3;

interface Setup {
  connections: number;
  maxConnections: number;
  readCap?: number;
  postgresCores: number;
}

const healthy = {
  connections: 4,
  maxConnections: DEFAULT_MAX_CONNECTIONS,
  postgresCores: cpus().length,
};
const slow = { ...healthy, postgresCores: 0.25 };

const SETUPS: Record<string, Setup> = {
  tenConnections: { ...healthy, connections: 10 },
  tenConnectionsRaisedLimit: { ...healthy, connections: 10, maxConnections: 250 },
  cap: healthy,
  noCap: { ...healthy, readCap: Infinity },
  slowPostgresCap: slow,
  slowPostgresNoCap: { ...slow, readCap: Infinity },
};

/** Redis loses every entry while 20,000 opens a second arrive for many links. */
async function emptied(codes: string[], setup: Setup) {
  await setMaxConnections(setup.maxConnections);
  await limitPostgres(setup.postgresCores);
  await flushRedis();
  await warmRedis(codes.slice(0, codes.length / 2));
  const fleet = await Fleet.start(setup);
  const pick = zipf(codes.length, seeded(3));
  const result = await load({
    perSecond: 20_000,
    seconds: 30,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, codes[pick()]!, n),
    at: { second: 10, run: flushRedis },
  });
  const { postgresErrors } = fleet.counts;
  const { redisFailures } = fleet;
  await fleet.stop();
  return { postgresErrors, redisFailures, ...result };
}

/** Every setup once a round, so that a busy moment of the machine does not fall on one of them. */
export async function redisEmptied(codes: string[]) {
  const rounds: Record<string, unknown[]> = {};
  for (let round = 0; round < ROUNDS; round++) {
    for (const [name, setup] of Object.entries(SETUPS)) {
      (rounds[name] ??= []).push(await emptied(codes, setup));
    }
  }
  await setMaxConnections(DEFAULT_MAX_CONNECTIONS);
  await limitPostgres(healthy.postgresCores);
  return rounds;
}

/** Redis stops answering, without closing its connections, for ten seconds. */
async function silent(codes: string[], redisTimeoutMs: number) {
  await flushRedis();
  await warmRedis(codes.slice(0, codes.length / 2));
  const fleet = await Fleet.start({ redisTimeoutMs });
  const pick = zipf(codes.length, seeded(4));
  const result = await load({
    perSecond: 2000,
    seconds: 30,
    counts: fleet.counts,
    send: (n) => open(fleet.servers, codes[pick()]!, n),
    at: {
      second: 10,
      run: async () => {
        await pauseRedis();
        await Bun.sleep(10_000);
        await resumeRedis();
      },
    },
  });
  const { redisFailures } = fleet;
  await fleet.stop();
  return { redisTimeoutMs, redisFailures, ...result };
}

export async function redisSilent(codes: string[]) {
  return { timeout5: await silent(codes, 5), timeout50: await silent(codes, 50) };
}
