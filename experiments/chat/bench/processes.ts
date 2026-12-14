import { Histogram } from "@lab/bench-kit/histogram";
import { Servers } from "@lab/bench-kit/servers";
import { cpuTimeUs, family } from "@lab/bench-kit/usage";
import type { ServerSettings } from "../src/run-server";
import { Crew } from "./crew";
import type { Lab } from "./lab";
import type { Check, Counts, Order, PhoneSettings, Result, Talk } from "./phones";
import { PEOPLE } from "./world";

const PORT = 18090;

/** Chat servers that can end and start again one by one. */
export class Fleet {
  private readonly servers: Servers[] = [];

  private constructor(
    private readonly lab: Lab,
    private readonly settings: ServerSettings,
  ) {}

  static async start(lab: Lab, changed: Partial<ServerSettings> = {}): Promise<Fleet> {
    const fleet = new Fleet(lab, {
      ...lab.addresses,
      port: PORT,
      connections: 4,
      way: "a list of who is where",
      receiptsEveryMs: 2000,
      withoutRedisMs: 3000,
      checksAfterBreak: true,
      answersFirst: false,
      drainPerSecond: 500,
      ...changed,
    });
    // Two at least: the apps of one that ends need another.
    const size = Math.max(2, lab.cpus.app.length);
    await Promise.all(Array.from({ length: size }, (_, i) => fleet.startOne(i)));
    return fleet;
  }

  get size(): number {
    return this.servers.length;
  }

  get pids(): number[] {
    return this.servers.flatMap(({ pids }) => pids);
  }

  async startOne(i: number): Promise<void> {
    this.servers[i] = await Servers.start({
      main: new URL("../src/run-server.ts", import.meta.url),
      processes: 1,
      cpus: this.lab.cpus.app,
      settings: this.settings,
    });
  }

  /** Ends a server as a crash does. */
  kill(i: number): Promise<void> {
    return this.servers[i]!.stop();
  }

  /** Starts a new server first, then lets the old one send its apps away. */
  async replace(i: number): Promise<void> {
    const [old] = this.servers[i]!.pids;
    await this.startOne(i);
    process.kill(old!, "SIGTERM");
    while (runs(old!)) await Bun.sleep(100);
  }

  async stop(): Promise<void> {
    await Promise.all(this.servers.map((server) => server.stop()));
  }
}

function runs(pid: number): boolean {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
}

export interface Talked extends Counts, Record<"sent" | "shown" | "back", Histogram> {
  asked: number;
}

/** The phones of everybody who is online. */
export class Phones {
  private constructor(private readonly crew: Crew<Order, Result | Check | null>) {}

  static async open(lab: Lab, changed: Partial<PhoneSettings> = {}): Promise<Phones> {
    const settings: PhoneSettings = {
      // One address has ports for 28,000 connections.
      servers: Array.from({ length: 8 }, (_, i) => `127.0.0.${i + 1}:${PORT}`),
      database: lab.addresses.database,
      people: PEOPLE,
      waitUpToMs: 1000,
      ...changed,
    };
    const { load } = lab.cpus;
    const program = new URL("phones.ts", import.meta.url);
    return new Phones(await Crew.start(program, load.length, load, settings));
  }

  async connect(perSecond = 4000): Promise<void> {
    await this.crew.ask({ connect: { perSecond } });
  }

  /** Starts the messages and returns. `result` waits for the last one. */
  async start(talk: Talk): Promise<void> {
    await this.crew.ask({ talk });
  }

  async result(): Promise<Talked> {
    const parts = (await this.crew.ask("result")) as Result[];
    const sum = sumOf(parts);
    const merged = (name: "sent" | "shown" | "back") => {
      const all = new Histogram();
      for (const part of parts) all.merge(new Histogram(part[name]));
      return all;
    };
    return {
      sent: merged("sent"),
      shown: merged("shown"),
      back: merged("back"),
      written: sum("written"),
      unanswered: sum("unanswered"),
      wasShown: sum("wasShown"),
      receipts: sum("receipts"),
      receiptFrames: sum("receiptFrames"),
      outOfOrder: sum("outOfOrder"),
      asked: sum("asked"),
    };
  }

  /** What is missing on the phones, and in Postgres. */
  async check(): Promise<Check> {
    const sum = sumOf((await this.crew.ask("check")) as Check[]);
    return { phones: sum("phones"), behind: sum("behind"), lost: sum("lost") };
  }

  async close(): Promise<void> {
    await this.crew.ask("disconnect");
    await Bun.sleep(1000);
    await this.crew.stop();
  }
}

const sumOf =
  <T>(parts: T[]) =>
  (name: keyof T) =>
    parts.reduce((all, part) => all + Number(part[name]), 0);

/** CPU time of each part of the system so far, in microseconds. */
export const cpuOf = (lab: Lab, fleet: Fleet) => ({
  servers: cpuTimeUs(fleet.pids),
  redis: cpuTimeUs([lab.redis.pid]),
  postgres: cpuTimeUs(family(lab.postgres.pid)),
});

export type Cpu = ReturnType<typeof cpuOf>;

/** The CPU time between two moments, divided among so many things. */
export const cpuEach = (before: Cpu, after: Cpu, things: number): Cpu => ({
  servers: rounded((after.servers - before.servers) / things),
  redis: rounded((after.redis - before.redis) / things),
  postgres: rounded((after.postgres - before.postgres) / things),
});

/** In milliseconds. */
export const timesOf = (all: Histogram) =>
  all.count
    ? { p50: rounded(all.at(0.5)), p99: rounded(all.at(0.99)), longest: rounded(all.at(1)) }
    : null;

/** Lets people talk, and measures the CPU time of each message once the start is over. */
export async function talkOn(lab: Lab, fleet: Fleet, phones: Phones, talk: Talk) {
  await phones.start(talk);
  await Bun.sleep(talk.warmSeconds * 1000);
  const before = cpuOf(lab, fleet);
  const seconds = talk.seconds - talk.warmSeconds;
  await Bun.sleep(seconds * 1000);
  const cpuUs = cpuEach(before, cpuOf(lab, fleet), talk.perSecond * seconds);
  await Bun.sleep(1000);
  return { ...said(await phones.result()), cpuUs };
}

/** The counts and the times of a talk, ready for the results file. */
export const said = ({ sent, shown, back, ...counts }: Talked) => ({
  sentMs: timesOf(sent),
  shownMs: timesOf(shown),
  ...(back.count ? { backMs: timesOf(back) } : {}),
  ...counts,
});

export const rounded = (value: number) => Number(value.toPrecision(3));

/** What people write in an ordinary evening, for one server's share of the apps. */
export const ORDINARY: Talk = {
  perSecond: 400,
  seconds: 30,
  warmSeconds: 5,
  shares: { pair: 80, group: 18, bigGroup: 2 },
  readsWithinMs: 0,
};
