interface Waiting<Item, Result> {
  item: Item;
  resolve: (result: Result) => void;
  reject: (reason: unknown) => void;
}

/**
 * Saves items together. One save runs at a time, and the items that arrive
 * meanwhile form the next one, so batches grow with the load and nobody waits
 * for a timer.
 */
export class Batcher<Item, Result> {
  private waiting: Waiting<Item, Result>[] = [];
  private saving = false;

  /** `save` returns one result for each item, in order. */
  constructor(private readonly save: (items: Item[]) => Promise<Result[]>) {}

  add(item: Item): Promise<Result> {
    return new Promise((resolve, reject) => {
      this.waiting.push({ item, resolve, reject });
      if (!this.saving) void this.drain();
    });
  }

  private async drain() {
    this.saving = true;
    // Requests that arrived in the same turn join the first batch.
    await new Promise((resolve) => setImmediate(resolve));
    while (this.waiting.length) {
      const batch = this.waiting;
      this.waiting = [];
      try {
        const results = await this.save(batch.map(({ item }) => item));
        batch.forEach(({ resolve }, i) => resolve(results[i]!));
      } catch (reason) {
        for (const { reject } of batch) reject(reason);
      }
    }
    this.saving = false;
  }
}
