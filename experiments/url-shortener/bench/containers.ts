import { $, RedisClient, SQL } from "bun";

const POSTGRES = { name: "url-shortener-postgres", port: 55432, image: "postgres:18-alpine" };
const REDIS = { name: "url-shortener-redis", port: 56379, image: "redis:7.4.2-alpine" };
const LOCAL = "127.0.0.1";

export const postgresUrl = `postgres://postgres:lab@${LOCAL}:${POSTGRES.port}/postgres`;
export const redisUrl = `redis://${LOCAL}:${REDIS.port}`;

export async function start(): Promise<void> {
  await stop();
  await $`docker run -d --name ${POSTGRES.name} -e POSTGRES_PASSWORD=lab -p ${LOCAL}:${POSTGRES.port}:5432 ${POSTGRES.image}`.quiet();
  await $`docker run -d --name ${REDIS.name} -p ${LOCAL}:${REDIS.port}:6379 ${REDIS.image} redis-server --save "" --appendonly no`.quiet();
  await postgresReady();
}

export async function stop(): Promise<void> {
  await $`docker rm -fv ${POSTGRES.name} ${REDIS.name}`.quiet().nothrow();
}

export async function setMaxConnections(limit: number): Promise<void> {
  await query((sql) => sql.unsafe(`ALTER SYSTEM SET max_connections = ${limit}`));
  await $`docker restart ${POSTGRES.name}`.quiet();
  await postgresReady();
}

/** Limits the share of the machine Postgres may use, in cores. */
export const limitPostgres = (cores: number) =>
  $`docker update --cpus ${cores} ${POSTGRES.name}`.quiet();

export const stopPostgres = () => $`docker stop ${POSTGRES.name}`.quiet();

export async function startPostgres(): Promise<void> {
  await $`docker start ${POSTGRES.name}`.quiet();
  await postgresReady();
}

export const pauseRedis = () => $`docker pause ${REDIS.name}`.quiet();
export const resumeRedis = () => $`docker unpause ${REDIS.name}`.quiet();

export async function flushRedis(): Promise<void> {
  const redis = new RedisClient(redisUrl);
  await redis.send("FLUSHALL", []);
  redis.close();
}

/** Runs one piece of work on a connection of its own. */
export async function query<T>(work: (sql: SQL) => Promise<T>): Promise<T> {
  const sql = new SQL(postgresUrl, { max: 1 });
  try {
    return await work(sql);
  } finally {
    await sql.close();
  }
}

// The image starts a temporary server first, which only listens inside the
// container, so a connection from outside means the real one is up.
async function postgresReady(): Promise<void> {
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      await query((sql) => sql`SELECT 1`);
      return;
    } catch {
      await Bun.sleep(500);
    }
  }
  throw new Error("Postgres did not start");
}
