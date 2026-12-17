import { cpus, totalmem } from "node:os";
import { saveResults } from "./results-file";

export interface SittingsOptions<Lab> {
  lab: Lab;
  runs: Record<string, (lab: Lab) => Promise<unknown>>;
  /** The names of the runs to do, again when the file holds them. All of them when empty. */
  only: string[];
  /** The whole list runs this many times, to show how much the numbers move. */
  sittings: number;
  /** Saved after every run, so a machine that goes away loses one run and not all of them. */
  file: URL;
  /** What a reader needs to know about the setup. */
  about?: object;
  /**
   * Keep what the file already holds. With no names, do only the runs it
   * lacks or that failed; named runs are done again. The file must come from
   * a machine like this one. `RESUME=1` by default.
   */
  resume?: boolean;
}

/** What the file holds for a run that threw. */
export interface FailedRun {
  error: string;
  seconds: number;
}

type Sitting = Record<string, unknown>;

/**
 * Does every run, several times over, and saves what each one returns. A run
 * that throws is saved as a {@link FailedRun} and the next run goes on; the
 * call throws at the end when any run failed.
 */
export async function measure<Lab>({
  lab,
  runs,
  only,
  sittings: count,
  file,
  about,
  resume = Bun.env.RESUME === "1",
}: SittingsOptions<Lab>): Promise<void> {
  const here = machine();
  const sittings = resume ? await earlier(file, here) : [];
  const results = { machine: here, ...about, sittings };
  const failed: string[] = [];
  for (let number = 1; number <= count; number++) {
    const sitting: Sitting = (sittings[number - 1] ??= {});
    for (const [name, run] of Object.entries(runs)) {
      if (only.length && !only.includes(name)) continue;
      if (!only.length && name in sitting && !isFailed(sitting[name])) continue;
      const time = new Date().toISOString().slice(11, 19);
      console.log(`${time} sitting ${number}: ${name}`);
      const started = performance.now();
      try {
        sitting[name] = await run(lab);
      } catch (error) {
        console.error(error);
        failed.push(`sitting ${number}: ${name}`);
        sitting[name] = {
          error: error instanceof Error ? (error.stack ?? error.message) : String(error),
          seconds: Math.round((performance.now() - started) / 100) / 10,
        } satisfies FailedRun;
      }
      await saveResults(file, results);
    }
  }
  if (failed.length) throw new Error(`These runs failed and are saved with their error: ${failed.join(", ")}`);
}

export const isFailed = (value: unknown): value is FailedRun =>
  typeof value === "object" && value !== null && "error" in value;

/** The sittings a file holds, when a machine like this one wrote it. */
async function earlier(file: URL, here: Machine): Promise<Sitting[]> {
  const saved = Bun.file(file);
  if (!(await saved.exists())) return [];
  const { machine: there, sittings } = (await saved.json()) as { machine: Machine; sittings: Sitting[] };
  if (there.cpu !== here.cpu || there.cpus !== here.cpus)
    throw new Error(`The file was written on ${there.cpus} × ${there.cpu}, not this machine; measure again without resume`);
  return sittings;
}

type Machine = ReturnType<typeof machine>;

const machine = () => ({
  cpu: cpus()[0]!.model,
  cpus: cpus().length,
  memoryGb: Math.round(totalmem() / 2 ** 30),
});
