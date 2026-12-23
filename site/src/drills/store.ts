import { isObject, stamp } from "../../shared/records.ts";
import { read, write } from "../storage.ts";
import type { Settings } from "./sim.ts";

export interface DrillRecord {
  /** Questions answered right at the first choice, in any round. */
  stars: string[];
  /** The choices of this round for each question, in order. */
  picks: Record<string, number[]>;
  /** The last setup the reader ran. */
  settings?: Settings;
  /** Every check of the build passed once. */
  built: boolean;
  /** The last change by the reader. Absent before the first. */
  changedAt?: number;
}

const KEY = "lab.drills.v1";
const CHANGED = "drills:change";

/** Another program or an old version can leave anything under the key. */
const isDrill = (value: unknown): value is DrillRecord =>
  isObject(value) &&
  Array.isArray(value.stars) &&
  isObject(value.picks) &&
  Object.values(value.picks).every(Array.isArray);

export function loadDrills(): Record<string, DrillRecord> {
  const all = read(KEY);
  if (!isObject(all)) return {};
  return Object.fromEntries(
    Object.entries(all).filter((entry): entry is [string, DrillRecord] => isDrill(entry[1])),
  );
}

export function loadDrill(id: string): DrillRecord {
  return loadDrills()[id] ?? { stars: [], picks: {}, built: false };
}

export function updateDrill(id: string, change: Partial<DrillRecord>): void {
  const drill = loadDrill(id);
  saveDrill(id, { ...drill, ...change, changedAt: stamp(drill.changedAt) });
}

/** Keeps a drill as it is, with the time it already carries. */
export function saveDrill(id: string, drill: DrillRecord): void {
  store({ ...loadDrills(), [id]: drill });
}

export function deleteDrill(id: string): void {
  const { [id]: _, ...rest } = loadDrills();
  store(rest);
}

function store(all: Record<string, DrillRecord>): void {
  write(KEY, all);
  window.dispatchEvent(new Event(CHANGED));
}

export function onDrillChange(listener: () => void, signal?: AbortSignal): void {
  window.addEventListener(CHANGED, listener, { signal });
}
