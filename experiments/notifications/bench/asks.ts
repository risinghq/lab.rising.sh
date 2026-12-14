import type { Ask } from "../src/messages";
import type { Lab } from "./lab";
import { delays } from "./pace";
import type { ProviderServer } from "./provider";

/** The messages that the bench asked for, and when. */
export class Asks {
  readonly at = new Map<string, number>();

  constructor(private readonly lab: Lab) {}

  async ask(ask: Omit<Ask, "requestKey">, queue?: string): Promise<void> {
    const from = Date.now();
    const id = await this.lab.messages.accept({ ...ask, requestKey: crypto.randomUUID() }, queue);
    this.at.set(id, from);
  }

  /** The time from the request to the provider, for the messages asked for in this part of the run. */
  delays({ delivered }: ProviderServer, from = 0, to = Infinity) {
    const asked = [...this.at].filter(([, at]) => at >= from && at < to);
    const arrived = asked.flatMap(([id, at]) => delivered.get(id)?.at! - at || []);
    return { asked: asked.length, ...delays(arrived) };
  }

  /** How many never arrived, and how many arrived twice. */
  faults({ delivered }: ProviderServer) {
    const times = [...this.at.keys()].map((id) => delivered.get(id)?.times ?? 0);
    return {
      asked: times.length,
      lost: times.filter((n) => n === 0).length,
      doubled: times.filter((n) => n > 1).length,
    };
  }
}
