/** Draws a finding from results.json as the SVG that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const { passing } = results.sittings[0]!;
const channels = passing["a channel for each conversation"].alone;
const places = passing["a list of who is where"].alone;

const bar = (label: string, { cpuUs }: { cpuUs: { redis: number } }) => ({
  label,
  value: cpuUs.redis,
  said: `${Math.round(cpuUs.redis).toLocaleString("en")} µs`,
});

const svg = barChart({
  title: "A list of who is where costs Redis more for every member",
  subtitle: "Work in Redis to pass on one message",
  description:
    "With a channel for each conversation, a message costs Redis about the same in a pair and in a group of 500. With a list of who is connected where, the group of 500 costs many times more.",
  bars: [
    bar("Channel, 2 people", channels.pair),
    bar("Channel, 20 people", channels.group),
    bar("Channel, 500 people", channels.bigGroup),
    bar("List, 2 people", places.pair),
    bar("List, 20 people", places.group),
    bar("List, 500 people", places.bigGroup),
  ],
});

await Bun.write(new URL("../charts/redis-work.svg", import.meta.url), svg);
