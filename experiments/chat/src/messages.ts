import { SQL } from "bun";
import { type Message, type Numbered, PAGE } from "./protocol";

const UNIQUE_VIOLATION = "23505";

export interface Draft {
  conversation: number;
  sender: number;
  text: string;
  /** Made by the app. */
  id: string;
}

export interface Saved {
  number: number;
  members: number[];
}

/** How far a person has read in a conversation. */
export interface Place {
  conversation: number;
  person: number;
  number: number;
}

/** Everything that asks Postgres. */
export class Messages {
  constructor(private readonly sql: SQL) {}

  /**
   * Gives the message the next number and stores it, in one statement. A message
   * that is stored already keeps its number. Returns null when the sender is not
   * in the conversation.
   */
  async save(draft: Draft): Promise<Saved | null> {
    try {
      return await this.trySaving(draft);
    } catch (error) {
      // Two tries of one message ran at the same time, and the other one won.
      if (!(error instanceof SQL.PostgresError) || error.errno !== UNIQUE_VIOLATION) throw error;
      return this.trySaving(draft);
    }
  }

  private async trySaving({ conversation, sender, text, id }: Draft): Promise<Saved | null> {
    const [row] = await this.sql`
      WITH people AS (
        SELECT array_agg(person) AS members FROM members WHERE conversation = ${conversation}::int
      ), first AS (
        SELECT number FROM messages
        WHERE conversation = ${conversation}::int AND app_id = ${id}::uuid
      ), next AS (
        UPDATE conversations SET last = last + 1
        WHERE id = ${conversation}::int AND NOT EXISTS (SELECT FROM first)
          AND ${sender}::int = ANY ((SELECT members FROM people)::int[])
        RETURNING last
      ), saved AS (
        INSERT INTO messages (conversation, number, sender, app_id, text)
        SELECT ${conversation}::int, last, ${sender}::int, ${id}::uuid, ${text}::text FROM next
        RETURNING number
      )
      SELECT number, members
      FROM (SELECT number FROM first UNION ALL SELECT number FROM saved) stored, people`;
    return row ? { number: row.number, members: [...row.members] } : null;
  }

  /** The next page for a member. Nobody else gets one. */
  async after(person: number, conversation: number, number: number): Promise<Message[]> {
    return this.sql`
      SELECT conversation, number, sender, text FROM messages
      WHERE conversation = ${conversation}::int AND number > ${number}::int
        AND EXISTS (SELECT FROM members
          WHERE conversation = ${conversation}::int AND person = ${person}::int)
      ORDER BY number LIMIT ${PAGE}::int`;
  }

  /** The newest number of every conversation of these people. */
  async newest(people: number[]): Promise<Map<number, Numbered[]>> {
    const rows = await this.sql`
      SELECT person, array_agg(conversation) AS conversations, array_agg(last) AS numbers
      FROM members JOIN conversations ON id = conversation
      WHERE person = ANY (${this.sql.array(people, "INTEGER")}) GROUP BY person`;
    return new Map(
      rows.map(({ person, conversations, numbers }: Row) => [
        person,
        Array.from(conversations, (id, i): Numbered => [id, numbers[i]!]),
      ]),
    );
  }

  async conversations(person: number): Promise<number[]> {
    const rows = await this.sql`
      SELECT conversation FROM members WHERE person = ${person}::int`;
    return rows.map(({ conversation }: { conversation: number }) => conversation);
  }

  async members(conversations: number[]): Promise<Map<number, number[]>> {
    const rows = await this.sql`
      SELECT conversation, array_agg(person) AS members FROM members
      WHERE conversation = ANY (${this.sql.array(conversations, "INTEGER")})
      GROUP BY conversation`;
    return new Map(
      rows.map((row: { conversation: number; members: Int32Array }) => [
        row.conversation,
        [...row.members],
      ]),
    );
  }

  /** Moves each person's place forward, never back, and returns the places that moved. */
  async read(places: Place[]): Promise<Place[]> {
    // One order for everybody, so two servers cannot each wait for the other.
    places.sort((a, b) => a.conversation - b.conversation || a.person - b.person);
    const column = (of: number[]) => this.sql.array(of, "INTEGER");
    return this.sql`
      WITH places AS (
        SELECT * FROM unnest(${column(places.map(({ conversation }) => conversation))},
          ${column(places.map(({ person }) => person))},
          ${column(places.map(({ number }) => number))}) AS t(conversation, person, number)
      ), locked AS (
        SELECT conversation, person, number FROM members JOIN places USING (conversation, person)
        WHERE read_to < number ORDER BY conversation, person FOR UPDATE OF members
      )
      UPDATE members SET read_to = locked.number FROM locked
      WHERE members.conversation = locked.conversation AND members.person = locked.person
      RETURNING members.conversation, members.person, locked.number`;
  }
}

interface Row {
  person: number;
  conversations: Int32Array;
  numbers: Int32Array;
}
