/** Stops the calls to a provider that is away, and tries one call from time to time. */
export class Breaker {
  private failures = 0;
  private closedUntil = 0;

  constructor(
    /** Failures in a row. */
    private readonly after: number,
    private readonly pauseMs: number,
  ) {}

  /** How many of these calls may go now. */
  allows(calls: number): number {
    if (this.failures < this.after) return calls;
    if (Date.now() < this.closedUntil) return 0;
    this.closedUntil = Date.now() + this.pauseMs;
    return 1;
  }

  worked() {
    this.failures = 0;
  }

  failed() {
    this.failures++;
    if (this.failures === this.after) this.closedUntil = Date.now() + this.pauseMs;
  }
}
