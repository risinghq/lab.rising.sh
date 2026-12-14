import { cpus, totalmem } from "node:os";
import { saveResults } from "./results-file";

export interface SittingsOptions<Lab> {
  lab: Lab;
  runs: Record<string, (lab: Lab) => Promise<unknown>>;
  /** The names of the runs to do. All of them when empty. */
  only: string[];
  /** The whole list runs this many times, to show how much the numbers move. */
  sittings: number;
  /** Saved after every run, so a machine that goes away loses one run and not all of them. */
  file: URL;
  /** What a reader needs to know about the setup. */
  about?: object;
}

/** Does every run, several times over, and saves what each one returns. */
export async function measure<Lab>({
  lab,
  runs,
  only,
  sittings: count,
  file,
  about,
}: SittingsOptions<Lab>): Promise<void> {
  const sittings: Record<string, unknown>[] = [];
  const results = { machine: machine(), ...about, sittings };
  for (let number = 1; number <= count; number++) {
    const sitting: Record<string, unknown> = {};
    sittings.push(sitting);
    for (const [name, run] of Object.entries(runs)) {
      if (only.length && !only.includes(name)) continue;
      const time = new Date().toISOString().slice(11, 19);
      console.log(`${time} sitting ${number}: ${name}`);
      sitting[name] = await run(lab);
      await saveResults(file, results);
    }
  }
}

const machine = () => ({
  cpu: cpus()[0]!.model,
  cpus: cpus().length,
  memoryGb: Math.round(totalmem() / 2 ** 30),
});
