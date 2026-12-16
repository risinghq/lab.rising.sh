import type { SQL } from "bun";

/** Nights are counted in days from this date. */
export const FIRST_DAY = "2027-01-01";

export interface Stay {
  roomType: number;
  /** Days after FIRST_DAY. */
  firstNight: number;
  nights: number;
  guest: number;
}

export type Answer = "booked" | "full";

/** The ways to take one room of a kind for several nights. */
export const METHODS = {
  /** Reads what is left, then adds one to every night. Two guests can both read the last room. */
  "read then write": readThenWrite,
  /** One update for each night, in the order the code happens to hold them. */
  "night by night, any order": (sql: SQL, stay: Stay) => nightByNight(sql, stay, shuffled(nightsOf(stay))),
  /** One update for each night, always from the first night on. */
  "night by night, in date order": (sql: SQL, stay: Stay) => nightByNight(sql, stay, nightsOf(stay)),
  /** One update for every night of the stay, which must change every night or none. */
  "one statement": oneStatement,
} satisfies Record<string, (sql: SQL, stay: Stay) => Promise<Answer>>;

export type Method = keyof typeof METHODS;

/** Ends a transaction that found a night full, so that nothing it changed stays. */
class Full extends Error {}

async function readThenWrite(sql: SQL, stay: Stay): Promise<Answer> {
  return booked(
    sql.begin(async (tx) => {
      const [{ left }] = await tx`
        SELECT min(rooms - sold)::int AS left FROM inventory
        WHERE room_type_id = ${stay.roomType}
          AND night >= ${FIRST_DAY}::date + ${stay.firstNight}::int
          AND night < ${FIRST_DAY}::date + ${stay.firstNight + stay.nights}::int`;
      if (!(left > 0)) throw new Full();
      await tx`
        UPDATE inventory SET sold = sold + 1
        WHERE room_type_id = ${stay.roomType}
          AND night >= ${FIRST_DAY}::date + ${stay.firstNight}::int
          AND night < ${FIRST_DAY}::date + ${stay.firstNight + stay.nights}::int`;
      await record(tx, stay);
    }),
  );
}

async function nightByNight(sql: SQL, stay: Stay, nights: number[]): Promise<Answer> {
  return booked(
    sql.begin(async (tx) => {
      for (const night of nights) {
        const { count } = await tx`
          UPDATE inventory SET sold = sold + 1
          WHERE room_type_id = ${stay.roomType} AND night = ${FIRST_DAY}::date + ${night}::int AND sold < rooms`;
        if (count !== 1) throw new Full();
      }
      await record(tx, stay);
    }),
  );
}

async function oneStatement(sql: SQL, stay: Stay): Promise<Answer> {
  return booked(
    sql.begin(async (tx) => {
      const { count } = await tx`
        UPDATE inventory SET sold = sold + 1
        WHERE room_type_id = ${stay.roomType}
          AND night >= ${FIRST_DAY}::date + ${stay.firstNight}::int
          AND night < ${FIRST_DAY}::date + ${stay.firstNight + stay.nights}::int
          AND sold < rooms`;
      if (count !== stay.nights) throw new Full();
      await record(tx, stay);
    }),
  );
}

export interface Offer {
  roomType: number;
  price: number;
}

/** The cheapest kinds of room in a city with a room free on every night of the stay. */
export async function search(sql: SQL, city: number, firstNight: number, nights: number): Promise<Offer[]> {
  return sql`
    SELECT i.room_type_id AS "roomType", sum(i.price)::int AS price
    FROM hotels h
    JOIN room_types r ON r.hotel_id = h.id
    JOIN inventory i ON i.room_type_id = r.id
    WHERE h.city = ${city}
      AND i.night >= ${FIRST_DAY}::date + ${firstNight}::int
      AND i.night < ${FIRST_DAY}::date + ${firstNight + nights}::int
    GROUP BY i.room_type_id
    HAVING count(*) = ${nights} AND min(i.rooms - i.sold) > 0
    ORDER BY price
    LIMIT 20`;
}

const record = (tx: SQL, stay: Stay) => tx`
  INSERT INTO bookings (room_type_id, first_night, nights, guest)
  VALUES (${stay.roomType}, ${FIRST_DAY}::date + ${stay.firstNight}::int, ${stay.nights}, ${stay.guest})`;

async function booked(work: Promise<unknown>): Promise<Answer> {
  try {
    await work;
    return "booked";
  } catch (error) {
    if (error instanceof Full) return "full";
    throw error;
  }
}

const nightsOf = ({ firstNight, nights }: Stay) => Array.from({ length: nights }, (_, i) => firstNight + i);

function shuffled<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j]!, items[i]!];
  }
  return items;
}
