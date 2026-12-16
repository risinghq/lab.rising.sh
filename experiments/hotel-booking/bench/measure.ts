/** Runs the tests on a real Postgres and its copy. `bun run measure NAME…` does only those. */
import { measure } from "@lab/bench-kit/sittings";
import { Lab } from "./lab";
import { contention } from "./runs/contention";
import { overbooking } from "./runs/overbooking";
import { search } from "./runs/search";
import { CITIES, HOTELS_PER_CITY, NIGHTS, ROOM_TYPES } from "./settings";

const lab = await Lab.open(`${Bun.env.BENCH_DIR ?? "/var/tmp"}/hotel-booking-bench`);
try {
  await measure({
    lab,
    runs: { contention, search, overbooking },
    only: Bun.argv.slice(2),
    sittings: Number(Bun.env.SITTINGS ?? 2),
    file: new URL(Bun.env.RESULTS ?? "results.json", import.meta.url),
    about: { share: lab.cpus, hotels: CITIES * HOTELS_PER_CITY, roomTypes: ROOM_TYPES, nights: NIGHTS },
  });
} finally {
  await lab.close();
}
process.exit(0);
