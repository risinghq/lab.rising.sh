/**
 * Keeps one answer for a short time. Requests that find it too old share a
 * single read of the new one.
 */
export class Kept<Value> {
  private value: Value | undefined;
  private readAt = -Infinity;
  private reading: Promise<Value> | null = null;

  constructor(
    private readonly read: () => Promise<Value>,
    private readonly forMs: number,
    private readonly now: () => number,
  ) {}

  get(): Promise<Value> | Value {
    if (this.now() - this.readAt < this.forMs) return this.value!;
    this.reading ??= this.refresh().finally(() => (this.reading = null));
    return this.reading;
  }

  private async refresh(): Promise<Value> {
    const startedAt = this.now();
    this.value = await this.read();
    this.readAt = startedAt;
    return this.value;
  }
}
