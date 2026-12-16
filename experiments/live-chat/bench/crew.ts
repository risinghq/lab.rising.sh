import { pinned } from "@lab/bench-kit/machine";
import { fileURLToPath } from "node:url";

/** Processes that do one thing after another for the bench, and answer. */
export class Crew<Order, Answer> {
  private constructor(private readonly members: Member<Order, Answer>[]) {}

  static async start<Order, Answer>(
    main: URL,
    processes: number,
    cpus: number[],
    settings: object,
  ): Promise<Crew<Order, Answer>> {
    const command = pinned(cpus, [process.execPath, fileURLToPath(main)]);
    const members = Array.from({ length: processes }, (_, index) => {
      return new Member<Order, Answer>(
        command,
        JSON.stringify({ ...settings, index, of: processes }),
      );
    });
    await Promise.all(members.map(({ answered }) => answered.promise));
    return new Crew(members);
  }

  get pids(): number[] {
    return this.members.map(({ pid }) => pid);
  }

  /** Gives all of them the same order and waits for every answer. */
  ask(order: Order): Promise<Answer[]> {
    return Promise.all(this.members.map((member) => member.ask(order)));
  }

  async stop(): Promise<void> {
    await Promise.all(this.members.map((member) => member.stop()));
  }
}

class Member<Order, Answer> {
  answered = Promise.withResolvers<Answer>();
  private isOver = false;
  private readonly process: Bun.Subprocess;

  constructor(command: string[], settings: string) {
    this.process = Bun.spawn(command, {
      env: { ...Bun.env, NODE_ENV: "production", SETTINGS: settings },
      stdout: "inherit",
      stderr: "inherit",
      serialization: "json",
      ipc: (answer) => this.answered.resolve(answer),
      onExit: (_, code) => {
        if (!this.isOver) this.answered.reject(new Error(`A bench process ended with code ${code}`));
      },
    });
    process.once("exit", () => this.process.kill("SIGKILL"));
  }

  get pid(): number {
    return this.process.pid;
  }

  ask(order: Order): Promise<Answer> {
    this.answered = Promise.withResolvers<Answer>();
    this.process.send(order);
    return this.answered.promise;
  }

  async stop(): Promise<void> {
    this.isOver = true;
    this.process.kill("SIGKILL");
    await this.process.exited;
  }
}

/** The other side: does the work of each order and answers it. */
export function serve<Order, Answer>(work: (order: Order) => Promise<Answer>): void {
  process.on("message", async (order: Order) => process.send!(await work(order)));
  process.send!("ready");
}
