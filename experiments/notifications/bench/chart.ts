/** Draws a finding from results.json as the SVG that the README and the lesson embed. */

import { barChart } from "@lab/bench-kit/bar-chart";
import results from "../results.json";

const { ways } = results.sittings[0]!.comeBack;

const bar = (label: string, { fallsAgain }: { fallsAgain: number }) => ({
  label,
  value: fallsAgain,
  said: String(fallsAgain),
});

const svg = barChart({
  title: "Only the shared limit lets the company stay up",
  subtitle: "How often the text company falls again after it comes back, with 40,000 texts waiting",
  description:
    "Waits and breakers alone still send too much at once, and the company falls again. With a limit that all workers share it does not fall again.",
  bars: [
    bar("A fixed wait", ways["a fixed wait"]),
    bar("A wait that doubles", ways["a wait that doubles"]),
    bar("And a random part", ways["doubles, with a random part"]),
    bar("And a breaker", ways["and a breaker"]),
    bar("Only a shared limit", ways["only a shared limit"]),
    bar("All of them together", ways["random, a breaker and a shared limit"]),
  ],
});

await Bun.write(new URL("../charts/falls-again.svg", import.meta.url), svg);
