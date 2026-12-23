// Where the lab keeps the reader's work in this browser. A browser can refuse to
// keep it: the storage is full, or its settings block it. The page then goes on
// with a copy in memory, and `onKeeping` lets it say so.

const memory = new Map<string, string>();
const CHANGED = "storage:keeping";
let keeping = true;

function tell(now: boolean): void {
  if (now === keeping) return;
  keeping = now;
  window.dispatchEvent(new Event(CHANGED));
}

/** The value under `key`, or undefined when there is none that can be read. */
export function read(key: string): unknown {
  try {
    const text = memory.get(key) ?? localStorage.getItem(key);
    return text === null ? undefined : JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Undefined removes the key. */
export function write(key: string, value: unknown): void {
  const text = JSON.stringify(value) as string | undefined;
  try {
    if (text === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, text);
    memory.delete(key);
    tell(true);
  } catch {
    if (text === undefined) memory.delete(key);
    else memory.set(key, text);
    tell(false);
  }
}

/** Calls `draw` now and whenever the browser stops or starts keeping what the page writes. */
export function onKeeping(draw: (keeping: boolean) => void): void {
  window.addEventListener(CHANGED, () => draw(keeping));
  draw(keeping);
}
