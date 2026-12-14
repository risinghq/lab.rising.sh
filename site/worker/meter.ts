import { DurableObject } from "cloudflare:workers";

/** The most the interviewer may cost in a day, in US dollars. */
const DAILY_BUDGET = 0.3;
/** A full run takes about 25 calls. */
const DAILY_CALLS = 120;

/**
 * Counts what the interviewer costs today, and the calls of each visitor. One
 * object holds the count for the whole site. It keeps no address: a visitor is
 * a hash with a salt that the next day replaces.
 */
export class Meter extends DurableObject {
  #sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.#sql.exec("CREATE TABLE IF NOT EXISTS today (day TEXT, salt TEXT, dollars REAL)");
    this.#sql.exec("CREATE TABLE IF NOT EXISTS visitor (id TEXT PRIMARY KEY, calls INTEGER)");
  }

  /** Counts one call for the visitor, or refuses it. */
  async admit(address: string): Promise<boolean> {
    const { salt, dollars } = this.#today();
    if (dollars >= DAILY_BUDGET) return false;
    const bytes = new TextEncoder().encode(salt + address);
    const id = await crypto.subtle.digest("SHA-256", bytes);
    const { calls } = this.#sql
      .exec<{ calls: number }>(
        `INSERT INTO visitor VALUES (hex(?), 1)
         ON CONFLICT (id) DO UPDATE SET calls = calls + 1 RETURNING calls`,
        id,
      )
      .one();
    return calls <= DAILY_CALLS;
  }

  spend(dollars: number): void {
    this.#today();
    this.#sql.exec("UPDATE today SET dollars = dollars + ?", dollars);
  }

  #today(): { salt: string; dollars: number } {
    const day = new Date().toISOString().slice(0, 10);
    const [row] = this.#sql
      .exec<{ salt: string; dollars: number }>("SELECT salt, dollars FROM today WHERE day = ?", day)
      .toArray();
    if (row) return row;
    const salt = crypto.randomUUID();
    this.#sql.exec("DELETE FROM today");
    this.#sql.exec("DELETE FROM visitor");
    this.#sql.exec("INSERT INTO today VALUES (?, ?, 0)", day, salt);
    return { salt, dollars: 0 };
  }
}
