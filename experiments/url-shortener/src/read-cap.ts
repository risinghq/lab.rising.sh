export class Overloaded extends Error {}

/** Runs at most `cap` pieces of work at once and refuses the rest. */
export class ReadCap {
  private active = 0;

  constructor(private readonly cap: number) {}

  async run<T>(work: () => Promise<T>): Promise<T> {
    if (this.active >= this.cap) throw new Overloaded();
    this.active++;
    try {
      return await work();
    } finally {
      this.active--;
    }
  }
}
