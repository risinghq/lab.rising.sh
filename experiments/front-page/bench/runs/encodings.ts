import { type EncodingName, ENCODINGS, PageEncoder } from "../../src/encoding";
import { PostgresStore } from "../../src/postgres-store";
import type { Lab } from "../lab";
import { POSTS } from "../seed-posts";

const REPEATS = 20_000;

/** Bytes and CPU time of each compression, for the two pages. */
export async function encodings(lab: Lab) {
  await lab.postgres.copy("popular");
  const pages = await lab.postgres.server.query("run", async (sql) => {
    const store = new PostgresStore(sql, "batched");
    return { frontPage: await store.newest(), post: await store.find(POSTS) };
  });
  const names = Object.keys(ENCODINGS) as EncodingName[];
  return Object.fromEntries(
    names.map((name) => [name, measure(name, pages.frontPage, pages.post!)]),
  );
}

function measure(name: EncodingName, frontPage: object, post: object) {
  const encoder = new PageEncoder(name);
  const one = (content: object) => {
    const bytes = encoder.page(content).compressed!.length;
    for (let i = 0; i < REPEATS / 10; i++) encoder.page(content);
    const began = performance.now();
    for (let i = 0; i < REPEATS; i++) encoder.page(content);
    // Includes writing the JSON, which every encoding needs.
    return {
      bytes,
      us: Number((((performance.now() - began) * 1000) / REPEATS).toFixed(1)),
    };
  };
  return { frontPage: one(frontPage), post: one(post) };
}
