/** Runs some work, and says how long it took. */
export async function timed<T>(
  work: () => T | Promise<T>,
): Promise<{ ms: number; value: T }> {
  const started = performance.now();
  const value = await work();
  return { ms: Number((performance.now() - started).toFixed(1)), value };
}

/** Looks again and again until something is true. */
export async function until(
  isTrue: () => boolean,
  what: string,
  seconds = 120,
): Promise<void> {
  const end = performance.now() + seconds * 1000;
  while (!isTrue()) {
    if (performance.now() > end) throw new Error(`Never happened: ${what}`);
    await Bun.sleep(5);
  }
}

export function median(values: number[]): number {
  return values.toSorted((a, b) => a - b)[Math.floor(values.length / 2)]!;
}
