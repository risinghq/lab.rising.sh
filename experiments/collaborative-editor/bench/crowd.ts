import { Client } from "../src/client";
import { until } from "./timing";

const OPENED_AT_ONCE = 200;
const TYPE_EVERY_MS = 20;

/** The server that people are sent to. In a real setup the router knows it. */
export interface Route {
  port: number;
}

/** People with real editors, who type text that can be found again. */
export class Crowd {
  private typing: Timer | undefined;

  private constructor(
    readonly people: Person[],
    private readonly route: Route,
  ) {}

  /** Opens every document in `each` editors. */
  static async open(
    route: Route,
    documents: number[],
    each: number,
  ): Promise<Crowd> {
    const people = documents.flatMap((document) =>
      Array.from({ length: each }, (_, seat) => ({ document, seat })),
    );
    const opened: Person[] = [];
    while (people.length)
      opened.push(
        ...(await Promise.all(
          people
            .splice(0, OPENED_AT_ONCE)
            .map(({ document, seat }) => Person.open(route, document, seat)),
        )),
      );
    const crowd = new Crowd(opened, route);
    await crowd.arrived();
    return crowd;
  }

  /** How many are live on the server that the route names. */
  get there(): number {
    return this.people.filter((person) => person.isOn(this.route.port)).length;
  }

  arrived(): Promise<void> {
    return until(() => this.there === this.people.length, "everyone is live");
  }

  /** People take turns, so each types as often as the others. */
  startTyping(perSecond: number): void {
    const started = performance.now();
    let typed = 0;
    this.typing = setInterval(() => {
      const due = ((performance.now() - started) / 1000) * perSecond;
      for (; typed < due; typed++)
        this.people[typed % this.people.length]!.type();
    }, TYPE_EVERY_MS);
  }

  stopTyping(): void {
    clearInterval(this.typing);
  }

  /** Waits until everything is stored, and compares the documents with what was typed. */
  async check() {
    await this.arrived();
    await until(
      () => this.people.every(({ client }) => client.editor.saved),
      "everything is saved",
    );
    const found = { typed: 0, missing: 0, twice: 0, differentTexts: 0 };
    const byDocument = Map.groupBy(this.people, ({ document }) => document);
    for (const [document, people] of byDocument) {
      const response = await fetch(urlOf(this.route.port, document, 0));
      const { text, version } = await response.json();
      await until(
        () => people.every(({ version: own }) => own >= version),
        "everyone has the last version",
      );
      for (const { client, marks } of people) {
        if (client.editor.text !== text) found.differentTexts++;
        for (const mark of marks) {
          const times = text.split(mark).length - 1;
          found.typed++;
          if (times === 0) found.missing++;
          if (times > 1) found.twice++;
        }
      }
    }
    return found;
  }

  close(): void {
    this.stopTyping();
    for (const { client } of this.people) client.disconnect();
  }
}

export class Person {
  /** Everything this person typed. Each is unique. */
  readonly marks: string[] = [];
  private constructor(
    readonly document: number,
    readonly client: Client,
    private readonly connection: Route,
  ) {}

  static async open(
    route: Route,
    document: number,
    seat: number,
  ): Promise<Person> {
    const connection = { port: route.port };
    const client = await Client.open({
      // The client reads this each time it connects, so the route can change.
      get url() {
        connection.port = route.port;
        return urlOf(route.port, document, seat);
      },
      name: `Seat ${seat}`,
    });
    return new Person(document, client, connection);
  }

  get version(): number {
    return this.client.editor.state.version;
  }

  isOn(port: number): boolean {
    return this.client.live && this.connection.port === port;
  }

  /** Adds a mark at the end of the text. */
  type(): void {
    const { session, text } = this.client.editor.state;
    const mark = `<${session.slice(0, 13)}:${this.marks.length}>`;
    this.marks.push(mark);
    this.client.edit(text.length ? [text.length, mark] : [mark]);
  }
}

/** Each seat has a server address of its own, because one address has only 28,000 ports. */
function urlOf(port: number, document: number, seat: number): string {
  return `http://127.0.0.${seat + 1}:${port}/docs/${document}`;
}
