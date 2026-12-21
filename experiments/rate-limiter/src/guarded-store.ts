import type { Decision } from "./bucket";
import type { BucketStore, NamedLimit } from "./store";

export interface Guard {
  /** Seconds to wait for an answer. */
  timeout: number;
  /** After this many failures in a row, no call goes out. */
  failures: number;
  /** Seconds without calls. Then one call tries whether the store is back. */
  pause: number;
}

export const GUARD: Guard = { timeout: 0.005, failures: 5, pause: 1 };

/** A store that fails soon. It stops calling a store that does not answer. */
export class GuardedStore implements BucketStore {
  private failed = 0;
  private closedUntil = 0;

  constructor(
    private store: BucketStore,
    private now: () => number,
    private guard: Guard = GUARD,
  ) {}

  async take(caller: string, limits: NamedLimit[]): Promise<Decision[]> {
    if (this.failed >= this.guard.failures) this.allowOneTry();
    try {
      const decisions = await within(this.guard.timeout, this.store.take(caller, limits));
      this.failed = 0;
      return decisions;
    } catch (error) {
      this.failed++;
      if (this.failed === this.guard.failures) this.closedUntil = this.now() + this.guard.pause;
      throw error;
    }
  }

  private allowOneTry(): void {
    const now = this.now();
    if (now < this.closedUntil) throw new Error("The store did not answer a moment ago");
    this.closedUntil = now + this.guard.pause;
  }
}

function within<T>(seconds: number, answer: Promise<T>): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>();
  const timer = setTimeout(() => reject(new Error("The store took too long")), seconds * 1000);
  answer.then(resolve, reject).finally(() => clearTimeout(timer));
  return promise;
}
