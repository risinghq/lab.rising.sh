import { describe, expect, test } from "bun:test";
import { runSim, startOf, type Settings, type Sim } from "./sim.ts";
import { SIMS } from "./sims.ts";

function everySetup(sim: Sim): Settings[] {
  return sim.knobs.reduce<Settings[]>(
    (setups, knob) =>
      setups.flatMap((setup) => knob.options.map((_, index) => ({ ...setup, [knob.id]: index }))),
    [{}],
  );
}

const failures = (sim: Sim, settings: Settings) =>
  runSim(sim, settings)
    .checks.filter((check) => !check.pass)
    .map((check) => check.id);

describe.each(Object.entries(SIMS))("the %s build", (_, sim) => {
  const results = everySetup(sim).map((setup) => failures(sim, setup));

  test("starts broken and can be solved", () => {
    expect(failures(sim, startOf(sim))).not.toEqual([]);
    expect(results.filter((failed) => failed.length === 0).length).toBeGreaterThan(0);
  });

  test("needs every check: each one fails alone for some setup", () => {
    const alone = new Set(results.filter((failed) => failed.length === 1).flat());
    const all = runSim(sim, startOf(sim)).checks.map((check) => check.id);
    expect([...alone].sort()).toEqual([...all].sort());
  });
});
