import type { Method } from "../../src/booking";
import { sendGuests } from "../guests";
import type { Lab } from "../lab";
import { CONTENDED, CONTENTION } from "../settings";

const CASES: { method: Method; check: boolean }[] = [
  { method: "read then write", check: false },
  { method: "read then write", check: true },
  { method: "night by night, any order", check: true },
  { method: "night by night, in date order", check: true },
  { method: "one statement", check: true },
];

/** Many guests want the same kind of room for overlapping nights until it is full. */
export async function contention(lab: Lab) {
  const results = [];
  for (const { method, check } of CASES) {
    await lab.checkSold(check);
    const rounds = [];
    for (let round = 0; round < CONTENTION.rounds; round++) {
      await lab.clearContended();
      const sent = await sendGuests(lab, [{ role: "contend", method, connections: CONTENTION.connections }]);
      rounds.push({ ...sent.groups[0]!, seconds: sent.seconds, ...(await lab.oversold()) });
    }
    results.push({ method, check, ...totals(rounds) });
  }
  await lab.checkSold(true);
  return { roomNights: CONTENDED.rooms * CONTENDED.nights, rounds: CONTENTION.rounds, cases: results };
}

type Round = Awaited<ReturnType<typeof sendGuests>>["groups"][number] & {
  seconds: number;
  oversold: number;
  roomNightsSold: number;
  roomNightsBooked: number;
};

function totals(rounds: Round[]) {
  const sum = (of: (round: Round) => number) => rounds.reduce((total, round) => total + of(round), 0);
  const p99s = rounds.map((r) => r.bookMs?.p99 ?? 0).sort((a, b) => a - b);
  const errors: Record<string, number> = {};
  for (const round of rounds)
    for (const [name, count] of Object.entries(round.errors)) errors[name] = (errors[name] ?? 0) + count;
  return {
    booked: sum((r) => r.booked),
    full: sum((r) => r.full),
    deadlocks: sum((r) => r.deadlocks),
    gaveUp: sum((r) => r.gaveUp),
    checkRefused: sum((r) => r.checkRefused),
    oversold: sum((r) => r.oversold),
    roundsOversold: rounds.filter((r) => r.oversold > 0).length,
    roomNightsSold: sum((r) => r.roomNightsSold),
    roomNightsBooked: sum((r) => r.roomNightsBooked),
    /** The middle round's p99, so one slow round does not stand for all. */
    bookP99Ms: p99s[Math.floor(p99s.length / 2)],
    seconds: Math.round(sum((r) => r.seconds) * 100) / 100,
    errors,
  };
}
