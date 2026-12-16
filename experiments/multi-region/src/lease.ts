/**
 * A third place that hands out the right to take writes. It gives the right to
 * one region at a time, and to another only after the first one's time is up.
 */
export class Witness {
  private holder: string | null = null;
  private until = 0;

  constructor(private readonly leaseMs: number) {}

  /** The time the lease ends by the witness's clock, or null when another region holds it. */
  ask(region: string, now: number): number | null {
    if (this.holder !== null && this.holder !== region && now < this.until) return null;
    this.holder = region;
    this.until = now + this.leaseMs;
    return this.until;
  }
}

/**
 * What a region knows of its own lease. It counts from the moment it sent the
 * request, which is before the witness started counting, so the region gives up
 * the lease no later than the witness frees it.
 */
export class Lease {
  private until = 0;

  constructor(private readonly leaseMs: number) {}

  granted(askedAt: number): void {
    this.until = Math.max(this.until, askedAt + this.leaseMs);
  }

  holds(now: number): boolean {
    return now < this.until;
  }
}
