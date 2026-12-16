import { readdirSync, readFileSync } from "node:fs";

const CPUS = "/sys/devices/system/cpu";

/** Which CPUs each part of the bench runs on, so that none takes time from another. */
export interface Shares {
  app: number[];
  postgres: number[];
  load: number[];
}

/** Gives each part a third of the physical cores, with both threads of each core. */
export function shares(): Shares {
  const cores = physicalCores();
  const third = Math.floor(cores.length / 3);
  if (third === 0) throw new Error("The bench needs three physical cores");
  return {
    app: cores.slice(0, third).flat(),
    postgres: cores.slice(third, 2 * third).flat(),
    load: cores.slice(2 * third).flat(),
  };
}

/** The command, held to these CPUs. */
export const pinned = (cpus: number[], command: string[]) => [
  "taskset",
  "-c",
  cpus.join(","),
  ...command,
];

/** Each physical core, as the list of its CPUs. */
export function physicalCores(): number[][] {
  const siblings = readdirSync(CPUS)
    .filter((name) => /^cpu\d+$/.test(name))
    .map((name) =>
      readFileSync(
        `${CPUS}/${name}/topology/thread_siblings_list`,
        "utf8",
      ).trim(),
    );
  return [...new Set(siblings)].map(parseList);
}

/** Reads a kernel CPU list such as "0-1,24". */
function parseList(list: string): number[] {
  return list.split(",").flatMap((range) => {
    const [first, last = first] = range.split("-").map(Number);
    return Array.from({ length: last! - first! + 1 }, (_, i) => first! + i);
  });
}
