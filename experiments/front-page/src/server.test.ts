import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { gunzipSync } from "node:zlib";
import { PageEncoder } from "./encoding";
import { FreshPages, KeptPages } from "./pages";
import type { Post, PostSummary } from "./post";
import { routes } from "./server";
import { SQLITE_SCHEMA, SqliteStore } from "./sqlite-store";
import type { PostStore } from "./store";
import { signToken } from "./token";

const SECRET = "test-secret";
const ANA = 1;
const BEN = 2;
const TEXT = {
  title: "Kick-off",
  summary: "The match starts.",
  body: "The match starts at nine.",
};

/** A site on a real database in memory, with a clock the test moves. */
function site({ keepMs = 0 } = {}) {
  const db = new Database(":memory:");
  db.run(SQLITE_SCHEMA);
  db.run("INSERT INTO people (id, name) VALUES (1, 'Ana'), (2, 'Ben')");
  const clock = { now: 0 };
  const reads = { frontPage: 0 };
  const inner = new SqliteStore(db);
  const store: PostStore = {
    newest: () => (reads.frontPage++, inner.newest()),
    find: (id) => inner.find(id),
    publish: (post) => inner.publish(post),
    like: (like) => inner.like(like),
  };
  const encoder = new PageEncoder("gzip-1");
  const fresh = new FreshPages(store, encoder);
  const pages = keepMs
    ? new KeptPages(fresh, { forMs: keepMs, posts: 10, now: () => clock.now })
    : fresh;
  const api = routes({ store, pages, encoder, secret: SECRET });

  const request = (path: string, init?: RequestInit) =>
    new Request(`http://site${path}`, init);
  const as = (person: number | null): Record<string, string> =>
    person ? { authorization: `Bearer ${signToken(person, SECRET)}` } : {};
  const withId = (path: string, id: number | string, init?: RequestInit) =>
    Object.assign(request(path, init), { params: { id: String(id) } }) as never;

  return {
    clock,
    reads,
    frontPage: (headers = {}) =>
      api["/posts"].GET(request("/posts", { headers })),
    publish: (person: number | null, body: unknown = TEXT) =>
      api["/posts"].POST(
        request("/posts", {
          method: "POST",
          headers: as(person),
          body: JSON.stringify(body),
        }),
      ),
    open: (id: number | string) =>
      api["/posts/:id"].GET(withId(`/posts/${id}`, id)),
    like: (id: number | string, person: number | null, headers = as(person)) =>
      api["/posts/:id/like"].PUT(
        withId(`/posts/${id}/like`, id, { method: "PUT", headers }),
      ),
  };
}

const listed = async (response: Response) =>
  (await response.json()) as PostSummary[];

describe("reading", () => {
  test("the front page lists the 20 newest posts, newest first", async () => {
    const { publish, frontPage } = site();
    for (let n = 1; n <= 21; n++)
      await publish(ANA, { ...TEXT, title: `Post ${n}` });
    const posts = await listed(await frontPage());
    expect(posts.map(({ title }) => title)).toEqual(
      Array.from({ length: 20 }, (_, i) => `Post ${21 - i}`),
    );
    expect(posts[0]).toMatchObject({ author: "Ana", likes: 0 });
    expect(posts[0]).not.toHaveProperty("body");
  });

  test("a post page has the body, and an unknown one answers 404", async () => {
    const { publish, open } = site();
    await publish(ANA);
    expect(await (await open(1)).json()).toMatchObject({ id: 1, ...TEXT });
    for (const id of [2, 0, "1x", "99999999999"])
      expect((await open(id)).status).toBe(404);
  });

  test("the answer is compressed only for a client that can read it", async () => {
    const { publish, frontPage } = site();
    await publish(ANA);
    const plain = await frontPage();
    const compressed = await frontPage({ "accept-encoding": "gzip, zstd" });
    expect(plain.headers.get("content-encoding")).toBeNull();
    expect(compressed.headers.get("content-encoding")).toBe("gzip");
    expect(gunzipSync(await compressed.arrayBuffer()).toString()).toBe(
      await plain.text(),
    );
  });

  test("a kept front page is read once for everyone, and again when it is too old", async () => {
    const { clock, reads, publish, frontPage } = site({ keepMs: 1000 });
    await publish(ANA);
    await Promise.all(Array.from({ length: 50 }, () => frontPage()));
    expect(reads.frontPage).toBe(1);

    await publish(ANA);
    clock.now = 999;
    expect(await listed(await frontPage())).toHaveLength(1);
    clock.now = 1000;
    expect(await listed(await frontPage())).toHaveLength(2);
  });
});

describe("writing", () => {
  test("likes that arrive together count once for each person", async () => {
    const { publish, like, open } = site();
    await publish(ANA);
    const answers = await Promise.all([
      like(1, ANA),
      like(1, BEN),
      like(1, BEN),
      like(7, BEN),
    ]);
    expect(answers.map(({ status }) => status)).toEqual([204, 204, 204, 404]);
    await like(1, ANA);
    expect(((await (await open(1)).json()) as Post).likes).toBe(2);
  });

  test("needs a token this site signed", async () => {
    const { publish, like } = site();
    await publish(ANA);
    const [header, , signature] = signToken(ANA, SECRET).split(".");
    const benWithAnasSignature = `${header}.${signToken(BEN, SECRET).split(".")[1]}.${signature}`;
    expect((await publish(null)).status).toBe(401);
    expect((await like(1, null)).status).toBe(401);
    for (const token of [
      signToken(ANA, "other"),
      benWithAnasSignature,
      "nonsense",
    ]) {
      expect(
        (await like(1, null, { authorization: `Bearer ${token}` })).status,
      ).toBe(401);
    }
  });

  test.each([
    ["no title", { ...TEXT, title: "" }],
    ["a title that is too long", { ...TEXT, title: "a".repeat(201) }],
    ["no object", null],
  ])("refuses a post with %s", async (_, body) => {
    expect((await site().publish(ANA, body)).status).toBe(400);
  });
});
