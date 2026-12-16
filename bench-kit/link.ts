import { fileURLToPath } from "node:url";
import { pinned } from "./machine";

export interface LinkOptions {
  /** Where the far side listens. */
  target: number;
  /** Where the near side connects instead. */
  port: number;
  roundTripMs: number;
  cpus: number[];
}

/**
 * A network link between two places on one machine: a port that forwards to
 * another, each byte late by half the round trip in each direction. It runs in
 * a process of its own, so a busy bench does not make it later still.
 */
export class Link {
  private answered: (() => void) | null = null;

  private constructor(
    private readonly process: Bun.Subprocess,
    readonly port: number,
  ) {}

  static async start({ target, port, roundTripMs, cpus }: LinkOptions): Promise<Link> {
    const ready = Promise.withResolvers<void>();
    let link: Link | null = null;
    const child = Bun.spawn(pinned(cpus, [process.execPath, fileURLToPath(import.meta.url)]), {
      env: { ...Bun.env, LINK: JSON.stringify({ target, port, roundTripMs }) },
      stdout: "inherit",
      stderr: "inherit",
      ipc(message) {
        if (message === "ready") ready.resolve();
        else link?.answer();
      },
    });
    process.once("exit", () => child.kill("SIGKILL"));
    link = new Link(child, port);
    await ready.promise;
    return link;
  }

  /** Nothing crosses, as when a cable or a region is gone. Bytes already sent wait. */
  cut(): Promise<void> {
    return this.tell("cut");
  }

  /** Everything that waited crosses, and the link works again. */
  heal(): Promise<void> {
    return this.tell("heal");
  }

  async stop(): Promise<void> {
    this.process.kill("SIGKILL");
    await this.process.exited;
  }

  private answer(): void {
    const answered = this.answered;
    this.answered = null;
    answered?.();
  }

  private tell(order: "cut" | "heal"): Promise<void> {
    const { promise, resolve } = Promise.withResolvers<void>();
    this.answered = resolve;
    this.process.send(order);
    return promise;
  }
}

/** Bytes waiting to cross one way, and the socket they go to once it is open. */
class Lane {
  private readonly queue: { due: number; bytes: Uint8Array | null }[] = [];
  private unwritten: Uint8Array | null = null;
  private timer: Timer | null = null;
  private to: Bun.Socket<unknown> | null = null;

  constructor(
    private readonly link: Forwarder,
    /** Nothing leaves before this time: a new connection first waits out its handshake. */
    private notBefore: number,
  ) {}

  open(socket: Bun.Socket<unknown>): void {
    this.to = socket;
    this.pump();
  }

  /** `null` closes the far side once everything before it has crossed. */
  send(bytes: Uint8Array | null): void {
    const due = Math.max(performance.now(), this.notBefore) + this.link.delayMs;
    this.queue.push({ due, bytes: bytes && bytes.slice() });
    this.schedule();
  }

  drain(): void {
    if (!this.unwritten || !this.to) return;
    const written = this.to.write(this.unwritten);
    this.unwritten = written < this.unwritten.length ? this.unwritten.subarray(written) : null;
    if (!this.unwritten) this.pump();
  }

  pump(): void {
    this.timer = null;
    if (!this.to || this.link.isCut) return;
    const now = performance.now();
    while (!this.unwritten && this.queue.length && this.queue[0]!.due <= now) {
      const { bytes } = this.queue.shift()!;
      if (!bytes) {
        this.to.end();
        this.queue.length = 0;
        return;
      }
      const written = this.to.write(bytes);
      if (written < bytes.length) this.unwritten = bytes.subarray(written);
    }
    this.schedule();
  }

  private schedule(): void {
    if (this.timer || !this.queue.length || this.unwritten || this.link.isCut) return;
    this.timer = setTimeout(() => this.pump(), Math.max(0, this.queue[0]!.due - performance.now()));
  }

  clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}

interface Pair {
  toFar: Lane;
  toNear: Lane;
}

/** The far side of a link, in its own process. */
class Forwarder {
  isCut = false;
  readonly delayMs: number;
  private readonly pairs = new Set<Pair>();

  constructor(
    private readonly target: number,
    roundTripMs: number,
  ) {
    this.delayMs = roundTripMs / 2;
  }

  accept(near: Bun.Socket<Pair>): void {
    // The near side's first bytes leave only after the handshake's round trip.
    const pair = { toFar: new Lane(this, performance.now() + 2 * this.delayMs), toNear: new Lane(this, 0) };
    near.data = pair;
    pair.toNear.open(near);
    this.pairs.add(pair);
    Bun.connect({
      hostname: "127.0.0.1",
      port: this.target,
      socket: {
        open: (far) => pair.toFar.open(far),
        data: (_, bytes) => pair.toNear.send(bytes),
        drain: () => pair.toFar.drain(),
        close: () => pair.toNear.send(null),
        error: () => pair.toNear.send(null),
      },
    }).catch(() => pair.toNear.send(null));
  }

  close(pair: Pair): void {
    pair.toFar.send(null);
    this.pairs.delete(pair);
  }

  setCut(cut: boolean): void {
    this.isCut = cut;
    for (const { toFar, toNear } of this.pairs)
      for (const lane of [toFar, toNear]) {
        lane.clear();
        if (!cut) lane.pump();
      }
  }
}

if (import.meta.main) {
  const { target, port, roundTripMs } = JSON.parse(Bun.env.LINK!);
  const forwarder = new Forwarder(target, roundTripMs);
  Bun.listen<Pair>({
    hostname: "127.0.0.1",
    port,
    socket: {
      open: (near) => forwarder.accept(near),
      data: (near, bytes) => near.data.toFar.send(bytes),
      drain: (near) => near.data.toNear.drain(),
      close: (near) => forwarder.close(near.data),
      error: (near) => forwarder.close(near.data),
    },
  });
  process.on("message", (order) => {
    forwarder.setCut(order === "cut");
    process.send!("done");
  });
  process.send!("ready");
}
