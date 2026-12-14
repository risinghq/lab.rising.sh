import type { Answer, Bank } from "../src/bank";

export interface BankMood {
  /** A call takes between these. */
  slowMs: [number, number];
  /** Share of the charges whose answer never reaches the caller. */
  lost?: number;
  /** Share of the cards that the bank refuses. */
  refused?: number;
}

/** A bank in this process, which outlives the app processes that the bench kills. */
export class BankServer {
  readonly charges = new Map<string, { answer: Answer; refunds: number }>();
  /** Closes every connection at once, as a bank that is away. */
  away = false;
  private readonly server = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: (request) => this.answer(request) });

  constructor(public mood: BankMood) {}

  get url(): string {
    return this.server.url.href;
  }

  stop(): Promise<void> {
    return this.server.stop(true);
  }

  private async answer(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const key = url.searchParams.get("key")!;
    if (this.away) return new Response(null, { status: 503 });
    const { slowMs: [least, most], lost = 0 } = this.mood;
    const wait = least + Math.random() * (most - least);
    // The money moves half way, so a caller can die before and after it.
    await Bun.sleep(wait / 2);
    const answer = this.decide(url.pathname.slice(1), key);
    await Bun.sleep(wait / 2);
    if (url.pathname === "/charge" && Math.random() < lost) return new Response(null, { status: 504 });
    return Response.json(answer);
  }

  private decide(call: string, key: string): Answer | null {
    const charge = this.charges.get(key);
    if (call === "refund") charge!.refunds = 1;
    if (charge) return charge.answer;
    if (call === "ask") return null;
    const answer = call === "cancel" || Math.random() < (this.mood.refused ?? 0) ? "no" : "yes";
    this.charges.set(key, { answer, refunds: 0 });
    return answer;
  }
}

export class BankClient implements Bank {
  constructor(private readonly url: string) {}

  charge = (key: string): Promise<Answer> => this.call("charge", key);
  ask = (key: string): Promise<Answer | null> => this.call("ask", key);
  cancel = (key: string): Promise<Answer> => this.call("cancel", key);
  refund = async (key: string): Promise<void> => void (await this.call("refund", key));

  private async call<T>(name: string, key: string): Promise<T> {
    const response = await fetch(`${this.url}${name}?key=${key}`, { method: "POST", signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`The bank said ${response.status}`);
    return response.json() as Promise<T>;
  }
}
