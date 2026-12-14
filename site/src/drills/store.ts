// Stars and choices live in this browser's localStorage. An account keeps a copy
// (account/sync.ts).

import { stamp } from "../../shared/records.ts";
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
  /** Absent in drills before 2026-12-13. */
  changedAt?: number;
}

const KEY = "lab.drills.v1";
const CHANGED = "drills:change";

export function loadDrills(): Record<string, DrillRecord> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "{}") as Record<string, DrillRecord>;
  } catch {
    return {};
  }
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
  localStorage.setItem(KEY, JSON.stringify(all));
  window.dispatchEvent(new Event(CHANGED));
}

export function onDrillChange(listener: () => void, signal?: AbortSignal): void {
  window.addEventListener(CHANGED, listener, { signal });
}
