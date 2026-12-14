import { encode } from "./base62";

export const BLOCK_SIZE = 1000;

/** Hands out the first number of a block that no other server will get. */
export type LeaseBlock = () => Promise<number>;

/** Turns leased numbers into codes. Each server has its own. */
export class CodeSource {
  private next = 0;
  private end = 0;
  private lease: Promise<void> | undefined;

  constructor(
    private readonly leaseBlock: LeaseBlock,
    private readonly shuffle: (value: bigint) => bigint,
  ) {}

  async take(): Promise<string> {
    while (this.next === this.end) await this.refill();
    return encode(this.shuffle(BigInt(this.next++)));
  }

  // Creates that arrive together at the end of a block share one lease.
  private refill(): Promise<void> {
    this.lease ??= this.leaseBlock()
      .then((start) => {
        this.next = start;
        this.end = start + BLOCK_SIZE;
      })
      .finally(() => (this.lease = undefined));
    return this.lease;
  }
}
