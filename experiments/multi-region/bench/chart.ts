/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const count = (n: number) => n.toLocaleString("en");
const ms = (n: number) => `${n < 10 ? n.toFixed(1) : Math.round(n)} ms`;

const distance = sitting.distance;
const page = barChart({
  title: "Each trip across the ocean costs the whole round trip",
  subtitle: `Time to build one product page from Virginia's database, ${distance.roundTripMs} ms away, median`,
  description:
    "Six reads one after another pay the round trip six times, and a new connection pays it again for the handshake. One statement pays it once. A copy in the reader's own region pays none of it.",
  bars: distance.cases.map((c) => ({ label: c.how, value: c.p50, said: ms(c.p50) })),
});

const commit = sitting.commit;
const waits = barChart({
  title: "A commit that waits for a copy waits for the distance",
  subtitle: "Time for one order to commit on a single connection, median",
  description:
    "Virginia alone commits on its own disk. Waiting for Iowa adds its round trip, waiting for Tokyo adds a much longer one, and waiting for the nearer of two copies costs only the nearer one.",
  bars: commit.cases
    .filter((c) => c.connections === 1)
    .map((c) => ({ label: c.waitsFor, value: c.ms.p50, said: ms(c.ms.p50) })),
});

const lostRegion = sitting.lostRegion;
const lost = barChart({
  title: "A copy that lags loses the orders still on the way",
  subtitle: `Confirmed orders the copy never got when Virginia went dark, at ${count(lostRegion.ordersPerSecond)} orders a second`,
  description:
    "Virginia confirms an order before the copy has it. When Virginia goes, the orders still crossing to the copy go with it, and a farther copy has more of them on the way. A copy that Virginia waits for loses none.",
  bars: lostRegion.cases.map((c) => ({
    label: `${c.copy === "iowa" ? "Iowa" : "Tokyo"}${c.waitsForCopy ? ", Virginia waits" : ""}`,
    value: c.lost,
    said: count(c.lost),
  })),
});

const split = sitting.split;
const oversold = barChart({
  title: "Only a lease and a waiting commit stop the double sale",
  subtitle: `Units sold twice while the network split Virginia from Iowa for ${split.splitSeconds} s`,
  description:
    "When Iowa takes over as soon as Virginia stops answering, both sides sell the same units. A lease from a witness stops both selling at once, but orders Iowa never got are sold again. With the lease and a commit that waits for Iowa, nothing is sold twice.",
  bars: split.cases.map((c) => ({
    label: c.lease ? (c.waitsForIowa ? "Lease, waits for Iowa" : "Lease") : "Take over on silence",
    value: c.oversold,
    said: count(c.oversold),
  })),
});

await Bun.write(new URL("../charts/distance.svg", import.meta.url), page);
await Bun.write(new URL("../charts/commit.svg", import.meta.url), waits);
await Bun.write(new URL("../charts/lost-region.svg", import.meta.url), lost);
await Bun.write(new URL("../charts/split.svg", import.meta.url), oversold);
