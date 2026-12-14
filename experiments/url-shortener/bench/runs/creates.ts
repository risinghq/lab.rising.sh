import { longUrl } from "../seed";
import { Fleet } from "../fleet";
import { create } from "../requests";
import { query } from "../containers";

const PER_SERVER = 5000;
const AT_ONCE = 20;
const RACES = 200;

/** Twenty servers create links at once, then start again with empty blocks. */
export async function distinctCodes() {
  const codes: string[] = [];
  let leases = 0;
  for (let round = 0; round < 2; round++) {
    const fleet = await Fleet.start();
    const work = fleet.servers.flatMap((server) =>
      Array.from({ length: AT_ONCE }, async () => {
        for (let i = 0; i < PER_SERVER / AT_ONCE / 2 + 1; i++) {
          const response = await create(server, { url: longUrl("new") });
          if (response.status !== 201) throw new Error(`create answered ${response.status}`);
          codes.push(((await response.json()) as { code: string }).code);
        }
      }),
    );
    await Promise.all(work);
    leases += fleet.counts.leases;
    await fleet.stop();
  }
  const [row] = await query(
    (sql) => sql`SELECT count(*)::int AS stored FROM links WHERE long_url = ${longUrl("new")}`,
  );
  return { created: codes.length, distinct: new Set(codes).size, stored: row.stored, leases };
}

/** Twenty servers ask Postgres for one alias at the same moment. */
export async function aliasRaces() {
  const fleet = await Fleet.start();
  const winners: number[] = [];
  for (let race = 0; race < RACES; race++) {
    const body = { url: longUrl("alias"), alias: `race-${race}` };
    const answers = await Promise.all(fleet.servers.map((server) => create(server, body)));
    const won = answers.filter(({ status }) => status === 201).length;
    const refused = answers.filter(({ status }) => status === 409).length;
    if (won + refused !== answers.length) throw new Error("an alias race ended in an error");
    winners.push(won);
  }
  await fleet.stop();
  return { races: RACES, servers: 20, withOneWinner: winners.filter((won) => won === 1).length };
}
