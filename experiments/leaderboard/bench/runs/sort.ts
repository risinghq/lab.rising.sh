import type { Lab } from "../lab";
import { PLAYERS } from "../settings";

/** Every rank computed at once, in Postgres and in memory. */
export async function sort(lab: Lab) {
  await lab.ensureFilled();
  await lab.sql.unsafe("DROP TABLE IF EXISTS ranked");
  let started = performance.now();
  await lab.sql.unsafe("CREATE TABLE ranked AS SELECT id, rank() OVER (ORDER BY score DESC) AS rank FROM players");
  const postgresSeconds = (performance.now() - started) / 1000;
  await lab.sql.unsafe("DROP TABLE ranked");

  const scores = new Float64Array(PLAYERS);
  for (let i = 0; i < PLAYERS; i++) scores[i] = Math.random() * 2 ** 53;
  started = performance.now();
  scores.sort();
  const memorySeconds = (performance.now() - started) / 1000;
  return {
    players: PLAYERS,
    postgresSeconds: Number(postgresSeconds.toFixed(1)),
    memorySeconds: Number(memorySeconds.toFixed(2)),
  };
}
