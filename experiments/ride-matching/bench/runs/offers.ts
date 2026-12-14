import { type Seconds, Rides } from "../../src/rides";
import { DRIVERS, SECONDS, type Lab } from "../lab";

const RACES = Math.min(2000, DRIVERS / 2);
const RACES_AT_ONCE = 25;
const POINT = { x: 0, y: 0 };

/** Two servers, two riders, one driver. And answers that arrive at the worst moment. */
export async function offers(lab: Lab) {
  return {
    oneDriverForTwo: {
      "looks, then writes": await oneDriverForTwo(lab, (ride, driver) => lookThenWrite(lab, ride, driver)),
      "writes only if free": await oneDriverForTwo(lab, (ride, driver, rides) => rides.offer({ ride, turn: 1 }, driver)),
    },
    lateYes: await lateYes(lab),
    cancelAgainstYes: await cancelAgainstYes(lab),
  };
}

async function oneDriverForTwo(lab: Lab, offer: (ride: number, driver: number, rides: Rides) => Promise<boolean>) {
  const rides = await ready(lab, SECONDS);
  let both = 0;
  let one = 0;
  await races(async (driver) => {
    const pair = [await taken(lab, rides), await taken(lab, rides)];
    const won = (await Promise.all(pair.map((ride) => offer(ride, driver, rides)))).filter(Boolean).length;
    if (won === 2) both++;
    if (won === 1) one++;
  });
  return { races: RACES, bothOffered: both, oneOffered: one };
}

/** The yes arrives when the offer ends, and the next driver says yes as well. */
async function lateYes(lab: Lab) {
  const rides = await ready(lab, { ...SECONDS, offer: 0.2 });
  let first = 0;
  let second = 0;
  let both = 0;
  let nobody = 0;
  await races(async (driver) => {
    const ride = await taken(lab, rides);
    await rides.offer({ ride, turn: 1 }, driver);
    const next = async () => {
      await Bun.sleep(195);
      for (let tries = 0; tries < 20; tries++) {
        // The same as `take`, for this ride only.
        const [turn] = await lab.sql`
          UPDATE rides SET turn = turn + 1, look_at = now() + interval '3 s'
          WHERE id = ${ride} AND state = 'searching' AND look_at <= now() RETURNING turn`;
        if (turn) return (await rides.offer({ ride, turn: turn.turn }, driver + RACES)) && rides.accept(ride, driver + RACES);
        await Bun.sleep(2);
      }
      return false;
    };
    const late = Bun.sleep(185 + Math.random() * 20).then(() => rides.accept(ride, driver));
    const [a, b] = await Promise.all([late, next()]);
    if (a && b) both++;
    else if (a) first++;
    else if (b) second++;
    else nobody++;
  });
  return { races: RACES, first, second, both, nobody, ...(await lab.faults()) };
}

async function cancelAgainstYes(lab: Lab) {
  const rides = await ready(lab, SECONDS);
  let cancelled = 0;
  let accepted = 0;
  let both = 0;
  let none = 0;
  await races(async (driver) => {
    const ride = await taken(lab, rides);
    await rides.offer({ ride, turn: 1 }, driver);
    const [yes, no] = await Promise.all([rides.accept(ride, driver), rides.cancel(ride)]);
    if (yes && no) both++;
    else if (yes) accepted++;
    else if (no) cancelled++;
    else none++;
  });
  const [{ held }] = await lab.sql`
    SELECT count(*)::int AS held FROM drivers d JOIN rides r ON r.id = d.ride WHERE r.state = 'cancelled'`;
  return { races: RACES, accepted, cancelled, both, none, driversHeldByACancelledRide: held, ...(await lab.faults()) };
}

async function ready(lab: Lab, seconds: Seconds): Promise<Rides> {
  await lab.clear();
  return new Rides(lab.sql, seconds);
}

/** A ride that a server has taken. */
async function taken(lab: Lab, rides: Rides): Promise<number> {
  const ride = await rides.ask(1, POINT);
  await lab.sql`UPDATE rides SET turn = 1, look_at = now() + interval '3 s' WHERE id = ${ride}`;
  return ride;
}

async function lookThenWrite({ sql }: Lab, ride: number, driver: number): Promise<boolean> {
  const [row] = await sql`SELECT state FROM drivers WHERE id = ${driver}`;
  if (row.state !== "free") return false;
  await sql`UPDATE drivers SET state = 'offered', ride = ${ride}, until = now() + interval '14 s' WHERE id = ${driver}`;
  return true;
}

async function races(race: (driver: number) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: RACES_AT_ONCE }, async () => {
      while (next < RACES) await race(next++);
    }),
  );
}
