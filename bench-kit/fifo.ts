/** A queue whose `take` stays cheap when it is long. */
export class Fifo<Item> {
  private items: Item[] = [];
  private head = 0;

  add(item: Item): void {
    this.items.push(item);
  }

  take(): Item | undefined {
    if (this.head === this.items.length) return undefined;
    const item = this.items[this.head++];
    if (this.head > 10_000 && this.head * 2 > this.items.length) {
      this.items = this.items.slice(this.head);
      this.head = 0;
    }
    return item;
  }

  get size(): number {
    return this.items.length - this.head;
  }
}
