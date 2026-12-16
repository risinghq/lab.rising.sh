/** Draws the findings from results.json as the SVGs that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const sitting = results.sittings[0]!;
const count = (n: number) => n.toLocaleString("en");
const percent = (share: number) => `${Math.round(share * 100)}%`;

const contention = sitting.contention;
const label = (c: (typeof contention.cases)[number]) => (c.check ? c.method : `${c.method}, no check`);
const oversold = barChart({
  title: "Only a guard in the database stops the double sale",
  subtitle: `Room-nights sold twice, ${contention.rounds} rounds of 64 guests on ${contention.roomNights} room-nights`,
  description: `Read then write, with no check in the table, sold ${count(contention.cases[0]!.oversold)} room-nights twice. Every way with the check sold none twice.`,
  bars: contention.cases.map((c) => ({ label: label(c), value: c.oversold, said: count(c.oversold) })),
});
const deadlocks = barChart({
  title: "Taking the nights in date order ends the deadlocks",
  subtitle: `Deadlocks over ${contention.rounds} rounds of 64 guests`,
  description:
    "Two guests who lock the same nights in different orders can wait on each other for ever, and the database ends one of them. Locking in date order, or in one statement, gives every guest the same order.",
  bars: contention.cases.filter((c) => c.check).map((c) => ({ label: label(c), value: c.deadlocks, said: count(c.deadlocks) })),
});

const phases = sitting.search;
const cores = barChart({
  title: "Searches on a copy leave the primary to bookings",
  subtitle: "Processor cores the primary used in each phase",
  description:
    "The same searches run first on the primary and then on a copy that streams its changes. On the copy they cost the primary almost nothing.",
  bars: phases.map((p) => ({ label: p.phase, value: p.primaryCores, said: p.primaryCores.toFixed(2) })),
});

const replay = sitting.overbooking;
const rooms = Math.max(...replay.replays.map((r) => r.rooms));
const runs = replay.replays.filter((r) => r.rooms === rooms);
const none = runs.find((r) => r.share === 0)!;
const walked = barChart({
  title: "A little overbooking sells empty rooms; more sends guests away",
  subtitle: `Room-nights sent away for every 100 gained; ${count(replay.bookings)} real bookings, ${rooms} rooms`,
  description: `Holding more bookings than rooms fills the rooms that guests cancel late. Each bar is the room-nights a guest found no room, for every 100 room-nights gained over no overbooking.`,
  bars: runs
    .filter((r) => r.share > 0)
    .map((r) => {
      const gained = r.roomNightsStayed - none.roomNightsStayed;
      const per100 = gained > 0 ? (100 * r.roomNightsWalked) / gained : 0;
      return { label: `${percent(r.share)} over`, value: per100, said: String(Math.round(per100)) };
    }),
});

await Bun.write(new URL("../charts/oversold.svg", import.meta.url), oversold);
await Bun.write(new URL("../charts/deadlocks.svg", import.meta.url), deadlocks);
await Bun.write(new URL("../charts/search.svg", import.meta.url), cores);
await Bun.write(new URL("../charts/overbooking.svg", import.meta.url), walked);
