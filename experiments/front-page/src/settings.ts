import type { EncodingName } from "./encoding";
import type { LikeMethod } from "./postgres-store";

export interface Settings {
  port: number;
  /** A postgres: URL, or the path of a SQLite file. */
  database: string;
  /** Postgres connections of this process. */
  connections: number;
  likes: LikeMethod;
  encoding: EncodingName;
  /** How long a page is kept. Zero reads it again for every request. */
  keepMs: number;
  secret: string;
}
