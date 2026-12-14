import type { CardCompany, Charge, ListedCharge, Result } from "../src/company";
import { sign, type CompanyEvent } from "../src/events";

export const SECRET = "only for the bench";

export interface Mood {
  /** A call takes between these. */
  slowMs: [number, number];
  /** Share of the calls whose answer never reaches the caller. */
  lost?: number;
  /** Share of the cards that are refused. */
  refused?: number;
  /** How long a key is remembered. Without it, for ever. */
  keyLivesMs?: number;
}

export interface Reports {
  url: string;
  /** Share of the results that nobody is told about. */
  neverSent: number;
  /** The same event is sent up to this many times. */
  copies: number;
  lateMs: number;
}

/** A card company in this process, which outlives the shops that the bench kills. */
export class CompanyServer {
  /** Every time that a customer's money moved. */
  readonly charged: ListedCharge[] = [];
  readonly results = new Map<string, Result>();
  readonly refunds = new Map<string, { reference: string; amount: number }>();
  readonly eventsSent = { answered: 0, refused: 0 };
  away = false;
  reports: Reports | null = null;
  private readonly keys = new Map<string, { result: Result; until: number }>();
  private readonly server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    idleTimeout: 60,
    fetch: (request) => this.answer(request),
  });

  constructor(public mood: Mood) {}

  get url(): string {
    return this.server.url.href;
  }

  stop(): Promise<void> {
    return this.server.stop(true);
  }

  private async answer(request: Request): Promise<Response> {
    if (this.away) return new Response(null, { status: 503 });
    const call = new URL(request.url).pathname.slice(1);
    const body = await request.json();
    const [least, most] = this.mood.slowMs;
    const wait = least + Math.random() * (most - least);
    // The money moves half way, so a caller can die before and after it.
    await Bun.sleep(wait / 2);
    const answer = this.decide(call, body);
    await Bun.sleep(wait / 2);
    if (Math.random() < (this.mood.lost ?? 0)) return new Response(null, { status: 504 });
    return Response.json(answer);
  }

  private decide(call: string, body: Charge): Result | null {
    if (call === "find") return this.results.get(body.reference) ?? null;
    if (call === "refund") {
      this.refunds.set(body.key, { reference: body.reference, amount: body.amount });
      return null;
    }
    const known = this.keys.get(body.key);
    if (known && known.until > Date.now()) return known.result;
    const result = Math.random() < (this.mood.refused ?? 0) ? "refused" : "paid";
    this.keys.set(body.key, { result, until: Date.now() + (this.mood.keyLivesMs ?? Infinity) });
    this.results.set(body.reference, result);
    const { reference, amount, currency } = body;
    if (result === "paid") this.charged.push({ reference, amount, currency });
    this.tell({ id: `event ${reference}`, reference, result });
    return result;
  }

  private tell(event: CompanyEvent) {
    const { reports } = this;
    if (!reports || Math.random() < reports.neverSent) return;
    const copies = 1 + Math.floor(Math.random() * reports.copies);
    for (let copy = 0; copy < copies; copy++) void this.send(event, reports);
  }

  /** Sends until somebody answers 200, as the real ones do. */
  private async send(event: CompanyEvent, { url, lateMs }: Reports) {
    const body = JSON.stringify(event);
    for (let attempt = 0; attempt < 20; attempt++) {
      await Bun.sleep(Math.random() * lateMs * (attempt + 1));
      const response = await fetch(url, {
        method: "POST",
        body,
        headers: { signature: sign(SECRET, body) },
        signal: AbortSignal.timeout(5000),
      }).catch(() => null);
      if (response?.ok) return void this.eventsSent.answered++;
      this.eventsSent.refused++;
    }
  }
}

export class CompanyClient implements CardCompany {
  constructor(private readonly url: string) {}

  charge = (charge: Charge): Promise<Result> => this.call("charge", charge);
  find = (reference: string): Promise<Result | null> => this.call("find", { reference });
  refund = async (key: string, reference: string, amount: number): Promise<void> =>
    void (await this.call("refund", { key, reference, amount }));

  private async call<T>(name: string, body: object): Promise<T> {
    const response = await fetch(`${this.url}${name}`, {
      method: "POST",
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) throw new Error(`The card company said ${response.status}`);
    return response.json() as Promise<T>;
  }
}
