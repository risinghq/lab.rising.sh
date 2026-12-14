import { Database } from "bun:sqlite";
import { copyFileSync, existsSync, rmSync } from "node:fs";
import { SQLITE_SCHEMA } from "../src/sqlite-store";
import { type Popularity, PEOPLE, seedPosts } from "./seed-posts";

/** Writes the seeded posts to a new database file. */
export function seedSqlite(path: string, popularity: Popularity): void {
  remove(path);
  const db = new Database(path);
  db.run(SQLITE_SCHEMA);
  db.transaction(() => {
    const addPerson = db.query("INSERT INTO people VALUES (?, ?)");
    for (let id = 1; id <= PEOPLE; id++) addPerson.run(id, `Person ${id}`);
    const addPost = db.query(
      "INSERT INTO posts (id, title, summary, body, author_id, likes, published_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    );
    for (const {
      id,
      title,
      summary,
      body,
      authorId,
      likes,
      publishedAt,
    } of seedPosts(popularity)) {
      addPost.run(id, title, summary, body, authorId, likes, publishedAt);
    }
    db.run(
      "INSERT INTO likes SELECT posts.id, people.id FROM posts JOIN people ON people.id <= posts.likes",
    );
  })();
  db.run("ANALYZE");
  db.close();
}

/** Puts a fresh copy of a seeded file where the next run will use it. */
export function copySqlite(from: string, to: string): string {
  remove(to);
  copyFileSync(from, to);
  return to;
}

function remove(path: string): void {
  for (const file of [path, `${path}-wal`, `${path}-shm`])
    if (existsSync(file)) rmSync(file);
}
