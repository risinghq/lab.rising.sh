import { seeded } from "@lab/bench-kit/random";
import { City } from "../city";

const RIDERS = 3000;
const KM2 = 100;
const ASKED = [1, 5, 10, 20, 40];

/** How many of the nearest by straight line must we ask the road service about? */
export async function roads() {
  const city = new City();
  const random = seeded(5);
  const crossing = () => Math.floor(random() * city.crossings);
  const results: Record<string, object> = {};
  for (const perKm2 of [2, 20]) {
    const groups = { "near the river": [] as Extra[], elsewhere: [] as Extra[] };
    for (let rider = 0; rider < RIDERS; rider++) {
      const at = crossing();
      const drivers = Array.from({ length: perKm2 * KM2 }, crossing).sort((a, b) => city.metres(at, a) - city.metres(at, b));
      const seconds = city.secondsFrom(at);
      const best = (count: number) => Math.min(...drivers.slice(0, count).map((driver) => seconds[driver]!));
      const right = best(drivers.length);
      const group = groups[city.nearRiver(at) ? "near the river" : "elsewhere"];
      group.push({ right, extra: ASKED.map((count) => best(count) - right) });
    }
    for (const [name, riders] of Object.entries(groups)) results[`${perKm2} free a km², ${name}`] = summary(riders);
  }
  return results;
}

interface Extra {
  right: number;
  /** Seconds lost with each number in ASKED. */
  extra: number[];
}

function summary(riders: Extra[]) {
  return {
    riders: riders.length,
    bestSeconds: mean(riders.map(({ right }) => right)),
    asked: Object.fromEntries(
      ASKED.map((count, n) => {
        const extra = riders.map((rider) => rider.extra[n]!).sort((a, b) => a - b);
        return [
          count,
          {
            foundTheBest: extra.filter((seconds) => seconds === 0).length / extra.length,
            extraSeconds: mean(extra),
            extraSecondsP99: extra[Math.floor(extra.length * 0.99)]!,
          },
        ];
      }),
    ),
  };
}

const mean = (all: number[]) => all.reduce((a, b) => a + b, 0) / all.length;
