import type { Messages } from "./messages";
import type { Numbered } from "./protocol";

const PEOPLE_IN_ONE_QUERY = 200;

interface Waiting {
  person: number;
  answer: (numbers: Numbered[]) => void;
  fail: (error: unknown) => void;
}

/**
 * Asks for the newest numbers of many people with few queries. While two queries
 * run, everybody who arrives waits for the next one, which asks for all of them.
 */
export class Newest {
  private waiting: Waiting[] = [];
  private running = 0;

  constructor(private readonly messages: Messages) {}

  of(person: number): Promise<Numbered[]> {
    return new Promise((answer, fail) => {
      this.waiting.push({ person, answer, fail });
      if (this.running < 2) void this.run();
    });
  }

  private async run(): Promise<void> {
    this.running++;
    // Those who arrive in the same moment share the first query too.
    await Bun.sleep(0);
    while (this.waiting.length) {
      const asked = this.waiting.splice(0, PEOPLE_IN_ONE_QUERY);
      try {
        const numbers = await this.messages.newest(asked.map(({ person }) => person));
        for (const { person, answer } of asked) answer(numbers.get(person) ?? []);
      } catch (error) {
        for (const { fail } of asked) fail(error);
      }
    }
    this.running--;
  }
}
