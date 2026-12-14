import type { AuthenticationResponseJSON, WebAuthnCredential } from "@simplewebauthn/server";
import { DurableObject } from "cloudflare:workers";
import { MAX_PASSKEYS, type AccountSummary } from "../../shared/account.ts";
import {
  LIMITS,
  mergeRecords,
  same,
  type SyncRecord,
  type SyncReply,
  type SyncRequest,
} from "../../shared/records.ts";
import type { Env } from "../env.ts";
import { checkSignature, type Site } from "./passkeys.ts";

/** A browser that stays away this long signs in again. */
export const SESSION_DAYS = 180;
const DAY_MS = 86_400_000;
const MAX_SESSIONS = 20;

const SCHEMA = `
  CREATE TABLE account (created_at INTEGER, cursor INTEGER);
  CREATE TABLE passkey (
    id TEXT PRIMARY KEY, public_key BLOB, counter INTEGER, transports TEXT,
    added_at INTEGER, used_at INTEGER
  );
  CREATE TABLE session (hash TEXT PRIMARY KEY, seen_at INTEGER);
  CREATE TABLE record (key TEXT PRIMARY KEY, changed_at INTEGER, body TEXT, seq INTEGER);
  CREATE INDEX record_seq ON record (seq);
`;

type PasskeyRow = {
  id: string;
  public_key: ArrayBuffer;
  counter: number;
  transports: string;
  added_at: number;
  used_at: number;
};
type RecordRow = { key: string; changed_at: number; body: string | null; seq: number };

async function hashOf(token: string): Promise<string> {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return btoa(String.fromCharCode(...new Uint8Array(bytes)));
}

const credentialOf = (row: PasskeyRow): WebAuthnCredential => ({
  id: row.id,
  publicKey: new Uint8Array(row.public_key),
  counter: row.counter,
  transports: JSON.parse(row.transports),
});

const recordOf = (row: RecordRow): SyncRecord => ({
  key: row.key,
  changedAt: row.changed_at,
  body: row.body === null ? null : JSON.parse(row.body),
});

/**
 * One reader's account: its passkeys, the browsers signed in, and the records
 * they share. It holds no name, email or address.
 *
 * Every method that takes a `token` answers undefined when the token is not a
 * session of this account.
 */
export class Account extends DurableObject<Env> {
  #sql = this.ctx.storage.sql;

  /** Opens the account with its first passkey and signs the browser in. */
  async open(credential: WebAuthnCredential): Promise<string> {
    this.ctx.storage.transactionSync(() => {
      this.#sql.exec(SCHEMA);
      this.#sql.exec("INSERT INTO account VALUES (?, 0)", Date.now());
      this.#keep(credential);
    });
    return this.startSession();
  }

  /** Undefined when this account has no such passkey. Throws when the signature is wrong. */
  async signIn(
    site: Site,
    challenge: string,
    response: AuthenticationResponseJSON,
  ): Promise<string | undefined> {
    const row = this.#passkeys().find(({ id }) => id === response.id);
    if (!row) return undefined;
    const counter = await checkSignature(site, challenge, response, credentialOf(row));
    this.#sql.exec(
      "UPDATE passkey SET counter = ?, used_at = ? WHERE id = ?",
      counter,
      Date.now(),
      row.id,
    );
    return this.startSession();
  }

  /** For a browser that proved who it is, with a passkey or with a link. */
  async startSession(): Promise<string> {
    const token = crypto.randomUUID() + crypto.randomUUID();
    const hash = await hashOf(token);
    if (!this.#exists) throw new Error("The account is gone");
    this.#sql.exec("INSERT INTO session VALUES (?, ?)", hash, Date.now());
    this.#sql.exec(
      `DELETE FROM session WHERE hash NOT IN
       (SELECT hash FROM session ORDER BY seen_at DESC, rowid DESC LIMIT ?)`,
      MAX_SESSIONS,
    );
    return token;
  }

  async summary(token: string): Promise<AccountSummary | undefined> {
    if (!(await this.#admits(token))) return undefined;
    const kept = (kind: string) =>
      this.#number("SELECT count(*) AS n FROM record WHERE body NOTNULL AND key LIKE ?", kind);
    return {
      createdAt: this.#number("SELECT created_at AS n FROM account"),
      runs: kept("attempt:%"),
      drills: kept("drill:%"),
      browsers: this.#number("SELECT count(*) AS n FROM session"),
      passkeys: this.#passkeys().map((row) => ({
        id: row.id,
        addedAt: row.added_at,
        usedAt: row.used_at,
      })),
    };
  }

  async credentials(token: string): Promise<WebAuthnCredential[] | undefined> {
    return (await this.#admits(token)) ? this.#passkeys().map(credentialOf) : undefined;
  }

  async addPasskey(token: string, credential: WebAuthnCredential): Promise<true | undefined> {
    if (!(await this.#admits(token))) return undefined;
    if (this.#passkeys().length < MAX_PASSKEYS) this.#keep(credential);
    return true;
  }

  /** The last passkey stays: without one, nobody could sign in again. */
  async removePasskey(token: string, id: string): Promise<true | undefined> {
    if (!(await this.#admits(token))) return undefined;
    if (this.#passkeys().length > 1) this.#sql.exec("DELETE FROM passkey WHERE id = ?", id);
    return true;
  }

  async signOut(token: string): Promise<void> {
    const hash = await hashOf(token);
    if (this.#exists) this.#sql.exec("DELETE FROM session WHERE hash = ?", hash);
  }

  async signOutOthers(token: string): Promise<true | undefined> {
    if (!(await this.#admits(token))) return undefined;
    this.#sql.exec("DELETE FROM session WHERE hash != ?", await hashOf(token));
    return true;
  }

  async remove(token: string): Promise<true | undefined> {
    if (!(await this.#admits(token))) return undefined;
    await this.ctx.storage.deleteAll();
    return true;
  }

  /** Merges what a browser changed, then answers with all it has not seen. */
  async sync(token: string, { since, records }: SyncRequest): Promise<SyncReply | undefined> {
    if (!(await this.#admits(token))) return undefined;
    const merged = this.ctx.storage.transactionSync(() => records.map((r) => this.#merge(r)));
    const altered = merged.flatMap((record, i) =>
      record && !same(record, records[i]) ? record : [],
    );
    const rows = this.#sql
      .exec<RecordRow>(
        "SELECT * FROM record WHERE seq > ? ORDER BY seq LIMIT ?",
        since,
        LIMITS.batch + 1,
      )
      .toArray();
    const page = rows.slice(0, LIMITS.batch);
    return {
      records: [
        ...page.map(recordOf),
        ...altered.filter(({ key }) => !page.some((row) => row.key === key)),
      ],
      cursor: page.at(-1)?.seq ?? since,
      more: rows.length > page.length,
      refused: records.filter((_, i) => !merged[i]).map(({ key }) => key),
    };
  }

  /** The record as the account now holds it, or undefined when there is no room for it. */
  #merge(record: SyncRecord): SyncRecord | undefined {
    const [row] = this.#sql
      .exec<RecordRow>("SELECT * FROM record WHERE key = ?", record.key)
      .toArray();
    const stored = row && recordOf(row);
    const merged = stored ? mergeRecords(stored, record) : record;
    if (stored && same(stored, merged)) return stored;
    const count = this.#number("SELECT count(*) AS n FROM record");
    if (!stored && count >= LIMITS.records) return undefined;
    this.#sql.exec(
      "INSERT OR REPLACE INTO record VALUES (?, ?, ?, ?)",
      merged.key,
      merged.changedAt,
      merged.body && JSON.stringify(merged.body),
      this.#number("UPDATE account SET cursor = cursor + 1 RETURNING cursor AS n"),
    );
    return merged;
  }

  #number(query: string, ...values: string[]): number {
    return this.#sql.exec<{ n: number }>(query, ...values).one().n;
  }

  #keep({ id, publicKey, counter, transports = [] }: WebAuthnCredential): void {
    const now = Date.now();
    this.#sql.exec(
      "INSERT INTO passkey VALUES (?, ?, ?, ?, ?, ?)",
      id,
      publicKey,
      counter,
      JSON.stringify(transports),
      now,
      now,
    );
  }

  #passkeys(): PasskeyRow[] {
    if (!this.#exists) return [];
    return this.#sql.exec<PasskeyRow>("SELECT * FROM passkey ORDER BY added_at").toArray();
  }

  /** A deleted account, like one that never was, is an empty database. */
  get #exists(): boolean {
    const tables = "SELECT name FROM sqlite_master WHERE name = 'account'";
    return this.#sql.exec(tables).toArray().length > 0;
  }

  async #admits(token: string): Promise<boolean> {
    const hash = await hashOf(token);
    if (!this.#exists) return false;
    const now = Date.now();
    const [session] = this.#sql
      .exec<{ seen_at: number }>("SELECT seen_at FROM session WHERE hash = ?", hash)
      .toArray();
    if (!session || session.seen_at < now - SESSION_DAYS * DAY_MS) return false;
    // Once a day is enough to know that a browser is in use.
    if (session.seen_at < now - DAY_MS) {
      this.#sql.exec("UPDATE session SET seen_at = ? WHERE hash = ?", now, hash);
    }
    return true;
  }
}
