/** A trip's log: bytes that arrived in each step, and how long the step took. */
export interface Step {
  ms: number;
  bytes: number;
}

/**
 * Bytes the trip's network could carry from its start to each moment. The log
 * plays again from its start when it runs out.
 */
export class Link {
  private readonly at: number[] = [0];
  private readonly sent: number[] = [0];

  constructor(private readonly steps: Step[]) {
    for (const { ms, bytes } of steps) {
      this.at.push(this.at.at(-1)! + ms);
      this.sent.push(this.sent.at(-1)! + bytes);
    }
  }

  get lengthMs(): number {
    return this.at.at(-1)!;
  }

  get meanKbps(): number {
    return (this.sent.at(-1)! * 8) / this.lengthMs;
  }

  /** Bytes carried from the start of the trip to this many milliseconds in. */
  bytesBy(ms: number): number {
    const laps = Math.floor(ms / this.lengthMs);
    const into = ms - laps * this.lengthMs;
    let low = 0;
    let high = this.steps.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (this.at[middle]! <= into) low = middle;
      else high = middle - 1;
    }
    const step = this.steps[low]!;
    return laps * this.sent.at(-1)! + this.sent[low]! + ((into - this.at[low]!) * step.bytes) / step.ms;
  }
}
