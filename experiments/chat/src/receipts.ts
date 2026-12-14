import type { Messages } from "./messages";
import type { Passing } from "./passing";
import type { Numbered, ToApp } from "./protocol";

/**
 * Collects how far people have read, and stores and sends it all at once. A
 * place covers every message before it, so only the last one of each person
 * counts. Without a pause, every receipt goes out alone.
 */
export class Receipts {
  private waiting = new Map<string, { conversation: number; person: number; number: number }>();

  constructor(
    private readonly messages: Messages,
    private readonly passing: Passing,
    private readonly everyMs: number,
  ) {
    if (everyMs) setInterval(() => this.send().catch(console.error), everyMs);
  }

  async add(person: number, [conversation, number]: Numbered): Promise<void> {
    this.waiting.set(`${conversation} ${person}`, { conversation, person, number });
    if (!this.everyMs) await this.send();
  }

  async send(): Promise<void> {
    const places = [...this.waiting.values()];
    if (!places.length) return;
    this.waiting.clear();
    const moved = Map.groupBy(await this.messages.read(places), (place) => place.conversation);
    const members = await this.messages.members([...moved.keys()]);
    await Promise.all(
      Array.from(moved, ([conversation, people]) => {
        const read = { conversation, people: people.map((p): Numbered => [p.person, p.number]) };
        const text = JSON.stringify({ read } satisfies ToApp);
        return this.passing.pass(conversation, members.get(conversation) ?? [], text);
      }),
    );
  }
}
