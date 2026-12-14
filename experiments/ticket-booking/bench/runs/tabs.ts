import { Seats, SEATS_PER_FAN } from "../../src/seats";
import { EVENT, type Lab } from "../lab";
import { UnlockedFan } from "../other-holds";

const ROUNDS = 200;
const TABS = 10;
const SEATS_A_TAB = 4;

/** One fan presses the button in ten tabs at once, with different seats in each. */
export async function tabs(lab: Lab) {
  return {
    rounds: ROUNDS,
    tabs: TABS,
    seatsATab: SEATS_A_TAB,
    allowed: SEATS_PER_FAN,
    countOnly: await press(lab, new UnlockedFan(lab.sql)),
    fanLocked: await press(lab, new Seats(lab.sql)),
  };
}

async function press(lab: Lab, seats: Seats) {
  await lab.clear();
  let mostSeats = 0;
  let roundsOver = 0;
  for (let round = 0; round < ROUNDS; round++) {
    const holds = await Promise.all(
      Array.from({ length: TABS }, (_, tab) => {
        const first = 1 + (round * TABS + tab) * SEATS_A_TAB;
        return seats.hold(EVENT, round + 1, Array.from({ length: SEATS_A_TAB }, (_, i) => first + i));
      }),
    );
    const got = holds.filter(({ ok }) => ok).length * SEATS_A_TAB;
    mostSeats = Math.max(mostSeats, got);
    if (got > SEATS_PER_FAN) roundsOver++;
  }
  return { mostSeats, roundsOver };
}
