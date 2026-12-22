import { DurableObject } from "cloudflare:workers";

/** The most each service may cost in a day, in US dollars. */
const DAILY_BUDGET = { models: 0.3, speech: 1 };
export type Service = keyof typeof DAILY_BUDGET;

/** A full run that is spoken takes about 60 calls. */
const DAILY_CALLS = 240;

/**
 * Counts what each service costs today, and the calls of each visitor. One
 * object holds the count for the whole site. It keeps no address: a visitor is
 * a hash with a salt that the next day replaces.
 */
export class Meter extends DurableObject {
  #sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env);
    this.#sql.exec("DROP TABLE IF EXISTS today");
    this.#sql.exec("CREATE TABLE IF NOT EXISTS day (day TEXT, salt TEXT)");
    this.#sql.exec("CREATE TABLE IF NOT EXISTS spent (service TEXT PRIMARY KEY, dollars REAL)");
    this.#sql.exec("CREATE TABLE IF NOT EXISTS visitor (id TEXT PRIMARY KEY, calls INTEGER)");
  }

  /** Counts one call for the visitor, or refuses it. */
  async admit(address: string, service: Service): Promise<boolean> {
    const salt = this.#today();
    if (this.#spent(service) >= DAILY_BUDGET[service]) return false;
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

  spend(service: Service, dollars: number): void {
    this.#today();
    this.#sql.exec(
      `INSERT INTO spent VALUES (?, ?)
       ON CONFLICT (service) DO UPDATE SET dollars = dollars + excluded.dollars`,
      service,
      dollars,
    );
  }

  #spent(service: Service): number {
    const [row] = this.#sql
      .exec<{ dollars: number }>("SELECT dollars FROM spent WHERE service = ?", service)
      .toArray();
    return row?.dollars ?? 0;
  }

  /** The salt of today. A new day clears the counts. */
  #today(): string {
    const day = new Date().toISOString().slice(0, 10);
    const [row] = this.#sql
      .exec<{ salt: string }>("SELECT salt FROM day WHERE day = ?", day)
      .toArray();
    if (row) return row.salt;
    const salt = crypto.randomUUID();
    for (const table of ["day", "spent", "visitor"]) this.#sql.exec(`DELETE FROM ${table}`);
    this.#sql.exec("INSERT INTO day VALUES (?, ?)", day, salt);
    return salt;
  }
}
