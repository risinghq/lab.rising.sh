// A build is a small model of one design under one bad day. The reader sets the
// knobs within a budget, and every check must pass.

export interface Option {
  value: number;
  label: string;
  cost?: number;
}

export interface Knob {
  id: string;
  label: string;
  note: string;
  options: Option[];
  /** Index of the option the reader starts with. */
  start: number;
}

export interface Line {
  label: string;
  unit: string;
  /** One value for each `secondsPerPoint` of the run. */
  points: number[];
  limit?: { value: number; label: string };
}

export interface Check {
  id: string;
  label: string;
  pass: boolean;
  /** What the run showed, whether it passed or not. */
  seen: string;
}

export interface Outcome {
  lines: Line[];
  checks: Check[];
}

export interface Sim<Id extends string = string> {
  title: string;
  story: string;
  minutes: number;
  secondsPerPoint: number;
  events: { minute: number; label: string }[];
  budget: number;
  knobs: (Knob & { id: Id })[];
  /** Figures the model rests on, and where each comes from. */
  facts: string[];
  run(values: Record<Id, number>): Outcome;
}

/** The chosen option of each knob, by index. */
export type Settings = Record<string, number>;

export const startOf = (sim: Sim): Settings =>
  Object.fromEntries(sim.knobs.map((knob) => [knob.id, knob.start]));

export const costOf = (sim: Sim, settings: Settings): number =>
  sim.knobs.reduce((sum, knob) => sum + (knob.options[settings[knob.id]!]!.cost ?? 0), 0);

export function runSim(sim: Sim, settings: Settings): Outcome {
  const { lines, checks } = sim.run(
    Object.fromEntries(sim.knobs.map((knob) => [knob.id, knob.options[settings[knob.id]!]!.value])),
  );
  const cost = costOf(sim, settings);
  const budget: Check = {
    id: "budget",
    label: `The bill stays within ${sim.budget} credits`,
    pass: cost <= sim.budget,
    seen: `It costs ${cost}.`,
  };
  return { lines, checks: [...checks, budget] };
}

export const whole = (value: number): string => Math.round(value).toLocaleString("en");

export const percent = (share: number): string =>
  `${(share * 100).toLocaleString("en", { maximumFractionDigits: 1 })}%`;
