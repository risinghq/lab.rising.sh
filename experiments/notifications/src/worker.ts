import type { Allowance, Allowances } from "./allowance";
import { Breaker } from "./breaker";
import type { Job, Messages } from "./messages";
import type { Channel, Provider } from "./provider";

export interface Patience {
  firstWaitMs: number;
  /** The wait doubles after each try, up to this. */
  longestWaitMs: number;
  /** Spreads the waits, so messages that failed together do not come back together. */
  random: boolean;
  /** Without it, only the end of the message stops the tries. */
  mostTries?: number;
  breaker?: { after: number; pauseMs: number };
}

export const PATIENCE: Patience = {
  firstWaitMs: 10_000,
  longestWaitMs: 10 * 60_000,
  random: true,
  breaker: { after: 20, pauseMs: 1000 },
};

/** Places for calls at the same time. */
export class Places {
  private waiting: (() => void)[] = [];

  constructor(private free: number) {}

  /** Waits until a place is free, and takes as many as there are. */
  async take(most: number): Promise<number> {
    while (!this.free) await new Promise<void>((resolve) => this.waiting.push(resolve));
    const taken = Math.min(most, this.free);
    this.free -= taken;
    return taken;
  }

  giveBack(places: number) {
    this.free += places;
    if (places) for (const wake of this.waiting.splice(0)) wake();
  }
}

export interface Line {
  queue: string;
  channel: Channel;
  /** Its own, so a slow provider holds up nobody else. */
  places: Places;
  allowance: Allowance | null;
}

const MOST_AT_ONCE = 100;
const POLL_MS = 50;
const ALLOWANCE_POLL_MS = 5;

export class Worker {
  private readonly breakers = new Map<Channel, Breaker>();

  constructor(
    private readonly messages: Messages,
    private readonly allowances: Allowances,
    private readonly providers: Record<Channel, Provider>,
    private readonly patience: Patience,
    private readonly loanSeconds: number,
  ) {}

  /** Sends the messages of one line, for ever. */
  async run(line: Line): Promise<never> {
    const breaker = this.breakerOf(line.channel);
    for (;;) {
      const places = await line.places.take(MOST_AT_ONCE);
      // A message that is not taken keeps its tries.
      const most = breaker.allows(places);
      const loanEndsAt = Date.now() + this.loanSeconds * 1000;
      const jobs = most ? await this.messages.take(line.queue, most, this.loanSeconds) : [];
      const started = await this.start(line, jobs, loanEndsAt);
      line.places.giveBack(places - started);
      if (!jobs.length) await Bun.sleep(POLL_MS);
    }
  }

  /** Returns how many calls it has started. */
  private async start(line: Line, jobs: Job[], loanEndsAt: number): Promise<number> {
    const wanted: Job[] = [];
    for (const job of jobs) {
      const reason = whyNot(job);
      if (reason) await this.messages.end(job.id, "dropped", reason);
      else wanted.push(job);
    }
    let started = 0;
    while (started < wanted.length) {
      const left = wanted.length - started;
      const given = line.allowance ? await this.allowances.take(line.allowance, left) : left;
      // Another worker has the rest by now.
      if (Date.now() > loanEndsAt) return started;
      for (const job of wanted.slice(started, started + given)) void this.send(line, job);
      started += given;
      if (given < left) await Bun.sleep(ALLOWANCE_POLL_MS);
    }
    return started;
  }

  private async send({ places, channel }: Line, job: Job) {
    const breaker = this.breakerOf(channel);
    try {
      const { id, kind, count } = job;
      const answer = await this.providers[channel].send({ id, to: job.address!, kind, count });
      breaker.worked();
      if (answer === "accepted") await this.messages.sent(id);
      else {
        await this.messages.addressIsDead(job);
        await this.messages.end(id, "failed", answer);
      }
    } catch {
      breaker.failed();
      await this.tryLater(job);
    } finally {
      places.giveBack(1);
    }
  }

  private tryLater({ id, tries }: Job): Promise<void> {
    const { firstWaitMs, longestWaitMs, random, mostTries = Infinity } = this.patience;
    if (tries >= mostTries) return this.messages.end(id, "failed", "too many tries");
    const wait = Math.min(longestWaitMs, firstWaitMs * 2 ** (tries - 1));
    return this.messages.later(id, random ? wait * (0.5 + Math.random()) : wait);
  }

  private breakerOf(channel: Channel): Breaker {
    const known = this.breakers.get(channel);
    if (known) return known;
    const { after, pauseMs } = this.patience.breaker ?? { after: Infinity, pauseMs: 0 };
    const breaker = new Breaker(after, pauseMs);
    this.breakers.set(channel, breaker);
    return breaker;
  }
}

function whyNot({ old, wanted, address }: Job): string | null {
  if (old) return "too old";
  if (!wanted) return "not wanted";
  return address ? null : "no address";
}
