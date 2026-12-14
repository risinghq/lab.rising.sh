// What this browser knows about its account. It is here only while signed in.

export interface AccountState {
  /** The newest change of the account that this browser has taken in. */
  cursor: number;
  /** The `changedAt` of each record when this browser and the account last agreed. */
  agreed: Record<string, number>;
  /**
   * Keys of runs the reader deleted here, until the account knows. A run that is
   * only missing is not in here, so a browser that loses its data deletes nothing.
   */
  deleted: string[];
  syncedAt: number;
}

export const NEW_STATE: AccountState = { cursor: 0, agreed: {}, deleted: [], syncedAt: 0 };

const KEY = "lab.account.v1";
const CHANGED = "account:change";

export function readState(): AccountState | undefined {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "null") ?? undefined;
  } catch {
    return undefined;
  }
}

/** Undefined when the browser signs out. */
export function writeState(state: AccountState | undefined): void {
  if (state) localStorage.setItem(KEY, JSON.stringify(state));
  else localStorage.removeItem(KEY);
  window.dispatchEvent(new Event(CHANGED));
}

export function onStateChange(listener: () => void, signal?: AbortSignal): void {
  window.addEventListener(CHANGED, listener, { signal });
}
