import { type ServerWebSocket, SQL } from "bun";
import { Messages } from "./messages";
import { Newest } from "./newest";
import { ConversationChannels, type Passing, RedisLinks, type Way, WhoIsWhere } from "./passing";
import { type FromApp, RESTART, type ToApp } from "./protocol";
import { Receipts } from "./receipts";

export interface ServerOptions {
  database: string;
  redis: string;
  port: number;
  /** Connections to Postgres. */
  connections: number;
  way: Way;
  /** Receipts are collected for this long. 0 sends each one at once. */
  receiptsEveryMs: number;
  /** How often the apps hear the newest numbers while Redis is gone. 0 never tells them. */
  withoutRedisMs: number;
  /** Tells every app the newest numbers when Redis is back. */
  checksAfterBreak: boolean;
  /** Says "sent" as soon as the message is stored, before it is passed on. */
  answersFirst: boolean;
}

type App = ServerWebSocket<{ person: number }>;

/** "Sent" does not wait longer than this for a Redis that is slow. */
const PASS_PATIENCE_MS = 100;
const PASS_AGAIN_MS = 500;

/** Holds the connections of many apps. */
export class ChatServer {
  private readonly messages: Messages;
  private readonly newest: Newest;
  private readonly links: RedisLinks;
  private readonly passing: Passing;
  private readonly receipts: Receipts;
  private readonly apps = new Map<number, Set<App>>();
  private web!: Bun.Server<{ person: number }>;

  private constructor(private readonly options: ServerOptions) {
    this.messages = new Messages(new SQL(options.database, { max: options.connections }));
    this.newest = new Newest(this.messages);
    this.links = new RedisLinks(options.redis);
    const deliver = (people: number[], text: string) => {
      for (const person of people) for (const app of this.apps.get(person) ?? []) app.send(text);
    };
    this.passing =
      options.way === "a list of who is where"
        ? new WhoIsWhere(this.links, deliver)
        : new ConversationChannels(this.links, deliver, (person) =>
            this.messages.conversations(person),
          );
    this.receipts = new Receipts(this.messages, this.passing, options.receiptsEveryMs);
  }

  static async open(options: ServerOptions): Promise<ChatServer> {
    const server = new ChatServer(options);
    await server.links.open();
    await server.passing.listen();
    server.watchRedis();
    server.listen();
    return server;
  }

  /**
   * Redis keeps nothing for a connection that breaks. What was passed on in the
   * meantime is only in Postgres, and the apps cannot know.
   */
  private watchRedis(): void {
    const { listens } = this.links;
    listens.onconnect = async () => {
      await this.passing.listen();
      if (this.options.checksAfterBreak) await this.tellEverybody();
    };
    if (!this.options.withoutRedisMs) return;
    setInterval(() => {
      if (!listens.connected) this.tellEverybody().catch(console.error);
    }, this.options.withoutRedisMs);
  }

  private async tellEverybody(): Promise<void> {
    await Promise.all(Array.from(this.apps.keys(), (person) => this.tellNewest(person)));
  }

  private async tellNewest(person: number): Promise<void> {
    const newest = await this.newest.of(person);
    for (const app of this.apps.get(person) ?? []) write(app, { newest });
  }

  private listen(): void {
    this.web = Bun.serve<{ person: number }>({
      port: this.options.port,
      hostname: "0.0.0.0",
      reusePort: true,
      fetch: (request, server) => this.answer(request, server),
      websocket: {
        perMessageDeflate: false,
        // An app that reads too slowly is cut off. It comes back and asks for the rest.
        backpressureLimit: 1024 * 1024,
        closeOnBackpressureLimit: true,
        open: (app) => this.orClose(app, this.arrive(app)),
        message: (app, text) => this.orClose(app, this.hear(app, JSON.parse(String(text)))),
        close: (app) => void this.leave(app),
      },
    });
  }

  /** The app tries again on a new connection, so an error needs no other answer. */
  private orClose(app: App, work: Promise<void>): void {
    work.catch((error) => {
      console.error(error);
      app.close(1011);
    });
  }

  private async answer(request: Request, server: Bun.Server<{ person: number }>) {
    const { pathname, searchParams } = new URL(request.url);
    // Signing in is outside of this experiment.
    const person = Number(searchParams.get("person"));
    if (pathname === "/connect") {
      return server.upgrade(request, { data: { person } })
        ? undefined
        : new Response(null, { status: 426 });
    }
    const conversation = /^\/conversations\/(\d+)\/messages$/.exec(pathname)?.[1];
    if (!conversation) return new Response(null, { status: 404 });
    const after = Number(searchParams.get("after"));
    return Response.json(await this.messages.after(person, Number(conversation), after));
  }

  /** Listens first and asks for the numbers then, so no message falls in between. */
  private async arrive(app: App): Promise<void> {
    const { person } = app.data;
    const others = this.apps.get(person);
    if (others) others.add(app);
    else this.apps.set(person, new Set([app]));
    await this.passing.arrive(person);
    write(app, { newest: await this.newest.of(person) });
  }

  private async leave(app: App): Promise<void> {
    const { person } = app.data;
    const apps = this.apps.get(person)!;
    apps.delete(app);
    if (apps.size) return;
    this.apps.delete(person);
    await this.passing.leave(person).catch(() => {});
  }

  private async hear(app: App, said: FromApp): Promise<void> {
    if ("read" in said) return this.receipts.add(app.data.person, said.read);
    const { conversation, text, id } = said.send;
    const saved = await this.messages.save({ conversation, sender: app.data.person, text, id });
    if (!saved) return write(app, { refused: { id } });
    const { number, members } = saved;
    const message = { conversation, number, sender: app.data.person, text };
    const sent: ToApp = { sent: { id, number } };
    if (this.options.answersFirst) write(app, sent);
    // Every try is passed on: the server that heard the first one may have died
    // before it did so. An app shows each number once.
    const passed = this.passOn(conversation, members, JSON.stringify({ message } satisfies ToApp));
    if (this.options.answersFirst) return;
    if (this.links.asks.connected) await Promise.race([passed, Bun.sleep(PASS_PATIENCE_MS)]);
    write(app, sent);
  }

  private async passOn(conversation: number, members: number[], text: string): Promise<void> {
    for (;;) {
      try {
        await this.passing.pass(conversation, members, text);
        return;
      } catch {
        await Bun.sleep(PASS_AGAIN_MS);
      }
    }
  }

  /** Takes no new apps, and sends the ones it has to the other servers in parts. */
  async drain(perSecond: number): Promise<void> {
    void this.web.stop();
    const apps = [...this.apps.values()].flatMap((of) => [...of]);
    for (let i = 0; i < apps.length; i += perSecond / 10) {
      for (const app of apps.slice(i, i + perSecond / 10)) app.close(RESTART);
      await Bun.sleep(100);
    }
    await this.receipts.send();
  }
}

const write = (app: App, text: ToApp): void => void app.send(JSON.stringify(text));
