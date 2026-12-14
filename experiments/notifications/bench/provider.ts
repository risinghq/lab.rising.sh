import type { Outgoing, Provider } from "../src/provider";

export interface Mood {
  /** A call takes between these. */
  slowMs: [number, number];
  /** Calls that it accepts in any second. The rest get a refusal. */
  perSecond?: number;
  /** An id that it has seen is not sent again. */
  keepsIds: boolean;
  /** More calls than this in a second, and it goes away for a while. */
  falls?: { above: number; seconds: number };
}

export interface Delivered {
  at: number;
  times: number;
  to: string;
  kind: string;
  count: number;
}

/** A company that sends mails or texts, in the process of the bench, so it outlives the workers. */
export class ProviderServer {
  readonly delivered = new Map<string, Delivered>();
  calls = 0;
  tooFast = 0;
  failed = 0;
  falls = 0;
  away = false;
  private awayUntil = 0;
  /** The times of the last calls. */
  private readonly accepted: number[] = [];
  private readonly asked: number[] = [];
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
    const message: Outgoing = await request.json();
    const now = performance.now();
    this.calls++;
    const { falls, perSecond, slowMs } = this.mood;
    if (falls && !within(this.asked, falls.above, now) && now > this.awayUntil && !this.away) {
      this.falls++;
      this.awayUntil = now + falls.seconds * 1000;
    }
    if (this.away || now < this.awayUntil) {
      this.failed++;
      return new Response(null, { status: 503 });
    }
    if (perSecond && !within(this.accepted, perSecond, now)) {
      this.tooFast++;
      return new Response(null, { status: 429 });
    }
    const [least, most] = slowMs;
    const wait = least + Math.random() * (most - least);
    // The mail leaves half way, so a worker can die before and after it.
    await Bun.sleep(wait / 2);
    this.deliver(message);
    await Bun.sleep(wait / 2);
    return Response.json("accepted");
  }

  private deliver({ id, to, kind, count }: Outgoing) {
    const before = this.delivered.get(id);
    if (!before) this.delivered.set(id, { at: Date.now(), times: 1, to, kind, count });
    else if (!this.mood.keepsIds) before.times++;
  }
}

/** Notes a call, unless the last second holds `most` of them already. */
function within(times: number[], most: number, now: number): boolean {
  while (times.length && times[0]! <= now - 1000) times.shift();
  if (times.length >= most) return false;
  times.push(now);
  return true;
}

export class ProviderClient implements Provider {
  constructor(private readonly url: string) {}

  async send(message: Outgoing) {
    const response = await fetch(this.url, {
      method: "POST",
      body: JSON.stringify(message),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`The provider said ${response.status}`);
    return response.json() as Promise<"accepted">;
  }
}
