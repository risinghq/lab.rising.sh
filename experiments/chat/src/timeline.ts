import type { Message } from "./protocol";

/** What one phone has of one conversation: every message up to `last`, in order. */
export class Timeline {
  /** Messages that came before the ones in front of them. Most conversations never have one. */
  private early?: Map<number, Message>;
  private newest: number;

  constructor(public last: number) {
    this.newest = last;
  }

  /** Returns the messages that can be shown now. A message that comes twice is shown once. */
  add(message: Message): Message[] {
    this.knows(message.number);
    if (message.number <= this.last) return [];
    this.early ??= new Map();
    this.early.set(message.number, message);
    const shown: Message[] = [];
    for (let next; (next = this.early.get(this.last + 1)); shown.push(next)) {
      this.early.delete(++this.last);
    }
    if (!this.early.size) this.early = undefined;
    return shown;
  }

  /** The conversation has a message with this number. */
  knows(number: number): void {
    this.newest = Math.max(this.newest, number);
  }

  get hasGap(): boolean {
    return this.newest > this.last;
  }
}
