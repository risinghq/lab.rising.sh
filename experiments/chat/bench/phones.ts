/** Plays many phones at once. They run the same code as a real one. */
import { Histogram } from "@lab/bench-kit/histogram";
import { SQL } from "bun";
import { Phone } from "../src/phone";
import type { Message } from "../src/protocol";
import { serve } from "./crew";
import { idsOf, type Kind, KIND_NAMES, onlineOf } from "./world";

export interface PhoneSettings {
  servers: string[];
  database: string;
  /** Plays only those among the first so many people. */
  people: number;
  waitUpToMs: number;
}

export interface Talk {
  perSecond: number;
  seconds: number;
  /** The messages of the first seconds are not measured. */
  warmSeconds: number;
  /** Of 100 messages, how many go to each kind of conversation. */
  shares: Record<Kind, number>;
  /** People read a message within this time, and their app says so. 0 for no receipts. */
  readsWithinMs: number;
}

export type Order =
  /** Connects everybody and waits for all. */
  | { connect: { perSecond: number } }
  /** Starts to write messages, and answers at once. */
  | { talk: Talk }
  /** Waits for the end of the talk. */
  | "result"
  /** Compares every phone with Postgres. */
  | "check"
  | "disconnect";

export interface Counts {
  written: number;
  /** Messages without a "sent" so far. */
  unanswered: number;
  wasShown: number;
  /** People whose reading other phones heard of, and the frames that said it. */
  receipts: number;
  receiptFrames: number;
  /** Messages shown after another one than the one before them. */
  outOfOrder: number;
}

export interface Result extends Counts {
  sent: number[];
  shown: number[];
  /** From a lost connection to the next one that works. */
  back: number[];
  /** Messages that phones had to ask for. */
  asked: number;
}

export interface Check {
  phones: number;
  /** Conversations in which a phone lacks the newest message. */
  behind: number;
  /** Conversations in which Postgres lacks a message that was "sent". */
  lost: number;
}

const { index, of, ...settings }: PhoneSettings & { index: number; of: number } = JSON.parse(
  Bun.env.SETTINGS!,
);
const now = () => performance.timeOrigin + performance.now();
const WORDS = " ".padEnd(180, "lorem ipsum ");

const sql = new SQL(settings.database, { max: 1 });
const confirmed = new Map<number, number>();
let people: Person[] = [];
let onNewest = () => {};

let talk: Talk | undefined;
let talking = Promise.resolve();
let measureFrom = Infinity;
let counts: Counts;
let times: Record<"sent" | "shown" | "back", Histogram>;
clear();

function clear(): void {
  counts = { written: 0, unanswered: 0, wasShown: 0, receipts: 0, receiptFrames: 0, outOfOrder: 0 };
  times = { sent: new Histogram(), shown: new Histogram(), back: new Histogram() };
  for (const { phone } of people) phone.asked = 0;
}

class Person {
  readonly phone: Phone;
  private readonly lastShown = new Map<number, number>();
  private conversations?: Record<Kind, number[]>;
  private lostAt?: number;

  constructor(private readonly id: number) {
    this.phone = new Phone({
      person: id,
      servers: settings.servers,
      waitUpToMs: settings.waitUpToMs,
      onMessage: (message) => this.sees(message),
      onNewest: () => {
        if (this.lostAt) times.back.add(now() - this.lostAt);
        this.lostAt = undefined;
        onNewest();
      },
      onLost: () => (this.lostAt ??= now()),
      onReceipts: (readers) => {
        counts.receipts += readers;
        counts.receiptFrames++;
      },
    });
  }

  /** One of their conversations of this kind. */
  one(kind: Kind): number | undefined {
    this.conversations ??= this.byKind();
    const ids = this.conversations[kind];
    return ids[Math.floor(Math.random() * ids.length)];
  }

  private byKind(): Record<Kind, number[]> {
    const all = [...this.phone.conversations.keys()];
    const idsIn = ([first, last]: [number, number]) =>
      all.filter((id) => id >= first && id <= last);
    return {
      pair: idsIn(idsOf("pair")),
      group: idsIn(idsOf("group")),
      bigGroup: idsIn(idsOf("bigGroup")),
    };
  }

  private sees({ conversation, number, sender, text }: Message): void {
    const before = this.lastShown.get(conversation);
    if (before !== undefined && number !== before + 1) counts.outOfOrder++;
    this.lastShown.set(conversation, number);
    if (sender === this.id) return;
    if (talk?.readsWithinMs)
      setTimeout(
        () => this.phone.read(conversation, number),
        Math.random() * talk.readsWithinMs,
      );
    const writtenAt = Number(text.slice(0, text.indexOf(" ")));
    if (!(writtenAt >= measureFrom)) return;
    counts.wasShown++;
    times.shown.add(now() - writtenAt);
  }
}

async function connect(perSecond: number): Promise<void> {
  people = onlineOf(settings.people)
    .filter((_, i) => i % of === index)
    .map((id) => new Person(id));
  const all = Promise.withResolvers<void>();
  let missing = people.length;
  onNewest = () => {
    if (--missing === 0) all.resolve();
  };
  const began = now();
  for (const [i, { phone }] of people.entries()) {
    while (((now() - began) / 1000) * (perSecond / of) < i) await Bun.sleep(2);
    phone.connect();
  }
  await all.promise;
}

async function speak({ perSecond, seconds, warmSeconds }: Talk): Promise<void> {
  const each = perSecond / of;
  const began = now();
  measureFrom = began + warmSeconds * 1000;
  for (let i = 0; i < each * seconds; i++) {
    const due = began + (i / each) * 1000;
    while (now() < due) await Bun.sleep(1);
    write(due);
  }
}

function write(due: number): void {
  const person = people[Math.floor(Math.random() * people.length)]!;
  const conversation = person.one(anyKind());
  if (!conversation) return;
  const isMeasured = due >= measureFrom;
  const { sent } = times;
  if (isMeasured) counts.written++;
  counts.unanswered++;
  void person.phone.send(conversation, `${due}${WORDS}`).then((number) => {
    counts.unanswered--;
    confirmed.set(conversation, Math.max(number, confirmed.get(conversation) ?? 0));
    if (isMeasured) sent.add(now() - due);
  });
}

function anyKind(): Kind {
  let dice = Math.random() * 100;
  return KIND_NAMES.find((kind) => (dice -= talk!.shares[kind]) < 0) ?? "pair";
}

async function check(): Promise<Check> {
  const last = new Map<number, number>(await sql`SELECT id, last FROM conversations`.values());
  let behind = 0;
  for (const { phone } of people)
    for (const [id, timeline] of phone.conversations) if (timeline.last < last.get(id)!) behind++;
  const stored = new Map<number, number>(
    await sql`
      SELECT conversation, max(number) FROM messages
      WHERE conversation = ANY (${sql.array([...confirmed.keys()], "INTEGER")})
      GROUP BY conversation`.values(),
  );
  const lost = [...confirmed].filter(([id, number]) => number > (stored.get(id) ?? 0)).length;
  return { phones: people.length, behind, lost };
}

serve<Order, Result | Check | null>(async (order) => {
  if (order === "check") return check();
  if (order === "result") {
    await talking;
    return {
      ...counts,
      sent: times.sent.buckets,
      shown: times.shown.buckets,
      back: times.back.buckets,
      asked: people.reduce((all, { phone }) => all + phone.asked, 0),
    };
  }
  if (order === "disconnect") {
    for (const { phone } of people) phone.turnOff();
    people = [];
  } else if ("connect" in order) await connect(order.connect.perSecond);
  else {
    clear();
    talk = order.talk;
    talking = speak(talk);
  }
  return null;
});
