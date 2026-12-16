import { open, type FileHandle } from "node:fs/promises";

/** event, kind, id, buys, price, shares */
const WORDS = 6;
export const RECORD_BYTES = WORDS * 4;

/**
 * The orders the engine took, in its sequence, written to disk. One flush
 * carries every order that arrived while the one before it ran, up to
 * `batch` orders: with `batch` 1, each order waits for a flush of its own.
 */
export class Journal {
  readonly records: Int32Array;
  private readonly bytes: Uint8Array;
  private received = 0;
  /** Orders on disk, from the first. */
  durable = 0;
  private wake?: () => void;
  private closing = false;
  private readonly done: Promise<void>;

  private constructor(
    private readonly file: FileHandle,
    capacity: number,
    private readonly batch: number,
    private readonly onDurable: (orders: number) => void,
  ) {
    this.records = new Int32Array(capacity * WORDS);
    this.bytes = new Uint8Array(this.records.buffer);
    this.done = this.flushing();
  }

  static async open(path: string, capacity: number, batch: number, onDurable: (orders: number) => void = () => {}): Promise<Journal> {
    return new Journal(await open(path, "w"), capacity, batch, onDurable);
  }

  /** Orders received whole. */
  get count(): number {
    return Math.floor(this.received / RECORD_BYTES);
  }

  append(event: number, kind: number, id: number, buys: number, price: number, shares: number): void {
    const at = this.count * WORDS;
    this.records.set([event, kind, id, buys, price, shares], at);
    this.received += RECORD_BYTES;
    this.wake?.();
  }

  /** Takes bytes as they come off a connection, which may cut an order in two. */
  appendBytes(chunk: Uint8Array): void {
    this.bytes.set(chunk, this.received);
    this.received += chunk.byteLength;
    this.wake?.();
  }

  /** The bytes of orders `from` up to `to`, to send on. */
  slice(from: number, to: number): Uint8Array {
    return this.bytes.subarray(from * RECORD_BYTES, to * RECORD_BYTES);
  }

  /** Flushes what is left and closes the file. */
  async close(): Promise<void> {
    this.closing = true;
    this.wake?.();
    await this.done;
    await this.file.close();
  }

  private async flushing(): Promise<void> {
    for (;;) {
      const count = this.count;
      if (this.durable === count) {
        if (this.closing) return;
        await new Promise<void>((resolve) => (this.wake = resolve));
        this.wake = undefined;
        continue;
      }
      const end = Math.min(count, this.durable + this.batch);
      const from = this.durable * RECORD_BYTES;
      await this.file.write(this.bytes, from, end * RECORD_BYTES - from, from);
      await this.file.datasync();
      this.durable = end;
      this.onDurable(end);
    }
  }
}
