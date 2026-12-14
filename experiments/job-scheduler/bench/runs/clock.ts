import type { Lab } from "../lab";

/** The times a 2:30 job and an hourly job get on the two nights that change. */
export async function clock(lab: Lab) {
  const times = async (first: string, every: string, zone: string, from: string, count: number) => {
    const found: string[] = [];
    let after = from;
    for (let n = 0; n < count; n++) {
      const [row] = await lab.sql`
        SELECT next::text AS next, to_char(next AT TIME ZONE 'Europe/Berlin', 'MM-DD HH24:MI') AS berlin,
          to_char(next AT TIME ZONE 'UTC', 'HH24:MI') AS utc
        FROM next_time(${first}::timestamp, ${every}::interval, ${zone}, ${after}::timestamptz) next`;
      found.push(`${row.berlin} (${row.utc} UTC)`);
      after = row.next;
    }
    return found;
  };
  const daily = ["2026-01-01 02:30", "1 day", "Europe/Berlin"] as const;
  const hourly = ["2026-01-01 00:00", "1 hour"] as const;
  return {
    dailyInMarch: await times(...daily, "2026-03-28 00:00+01", 3),
    dailyInOctober: await times(...daily, "2026-10-24 00:00+02", 3),
    hourlyOnBerlinTime: await times(...hourly, "Europe/Berlin", "2026-10-25 00:30+02", 4),
    hourlyOnUtc: await times(...hourly, "UTC", "2026-10-25 00:30+02", 4),
  };
}
