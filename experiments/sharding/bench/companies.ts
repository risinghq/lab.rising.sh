import { seeded } from "@lab/bench-kit/random";
import { partOf } from "../src/parts";

export interface Company {
  id: number;
  tasks: number;
  /** Tasks in each project. */
  projects: number[];
  /** Its projects lie in parts of their own. */
  split: boolean;
  partOf(project: number): number;
}

export interface CompanyOptions {
  count: number;
  tasks: number;
  seed: number;
  /** The share of all tasks that company 1 holds. Without it, sizes fall off as they do among real customers. */
  giant?: number;
  /** Company 1 splits its tasks by project. */
  splitGiant?: boolean;
}

const PROJECTS = 8;
const GIANT_PROJECTS = 64;

/** Companies of many sizes: a few large ones and a long tail of small ones. */
export function makeCompanies({ count, tasks, seed, giant, splitGiant = false }: CompanyOptions): Company[] {
  const random = seeded(seed);
  const others = giant === undefined ? count : count - 1;
  const weights = Array.from({ length: others }, (_, rank) => (rank + 1) ** -0.6);
  const order = weights.map((weight) => ({ weight, key: random() })).sort((a, b) => a.key - b.key);
  const total = weights.reduce((a, b) => a + b, 0);
  const rest = giant === undefined ? tasks : tasks * (1 - giant);
  let next = 0;
  return Array.from({ length: count }, (_, index) => {
    const id = index + 1;
    const isGiant = giant !== undefined && id === 1;
    const size = isGiant ? Math.round(tasks * giant) : Math.max(1, Math.round((rest * order[next++]!.weight) / total));
    const split = isGiant && splitGiant;
    const parts = isGiant ? GIANT_PROJECTS : PROJECTS;
    const projects = Array.from({ length: parts }, (_, p) => Math.floor(size / parts) + (p < size % parts ? 1 : 0));
    return {
      id,
      tasks: size,
      projects,
      split,
      partOf: (project: number) => (split ? partOf(id, project) : partOf(id)),
    };
  });
}
