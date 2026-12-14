import { describe, expect, test } from "bun:test";
import { encode } from "./base62";
import { fleet } from "./fakes";
import type { Server } from "./server";

const LONG = "https://example.com/blog/how-we-scaled-search";

function create(server: Server, body: unknown, session: string | null = "creator-1") {
  const headers: Record<string, string> = session ? { authorization: session } : {};
  return server.handle(
    new Request("https://sho.rt/urls", { method: "POST", headers, body: JSON.stringify(body) }),
  );
}

const open = (server: Server, code: string) => server.handle(new Request(`https://sho.rt/${code}`));

describe("creating", () => {
  test("a link works on every server as soon as its creator has the code", async () => {
    const { servers } = fleet(2);
    const created = await create(servers[0]!, { url: LONG });
    expect(created.status).toBe(201);

    const { code, shortUrl } = (await created.json()) as { code: string; shortUrl: string };
    expect(shortUrl).toBe(`https://sho.rt/${code}`);
    for (const server of servers) {
      const opened = await open(server, code);
      expect([opened.status, opened.headers.get("location")]).toEqual([302, LONG]);
    }
  });

  test.each([
    ["a script URL", { url: "javascript:alert(1)" }],
    ["text that is not a URL", { url: "example" }],
    ["a reserved alias", { url: LONG, alias: "login" }],
    ["an alias with a slash", { url: LONG, alias: "a/b" }],
    ["a past expiry", { url: LONG, expiresAt: "2020-01-01T00:00:00Z" }],
    ["no object", null],
  ])("refuses %s", async (_, body) => {
    const { servers, store } = fleet();
    expect((await create(servers[0]!, body)).status).toBe(400);
    expect(store.rows.size).toBe(0);
  });

  test("needs a session", async () => {
    expect((await create(fleet().servers[0]!, { url: LONG }, null)).status).toBe(401);
  });

  test("twenty creators who want one alias get one 201 and nineteen 409s", async () => {
    const { servers } = fleet(20);
    const answers = await Promise.all(servers.map((s) => create(s, { url: LONG, alias: "sale" })));
    const statuses = answers.map((a) => a.status).sort();
    expect(statuses).toEqual([201, ...Array(19).fill(409)]);
  });

  test("a generated code that meets an alias moves to the next number", async () => {
    const { servers } = fleet();
    await create(servers[0]!, { url: "https://example.com/alias", alias: encode(1n) });
    const created = await create(servers[0]!, { url: LONG });
    expect(await created.json()).toMatchObject({ code: encode(2n) });
  });
});

describe("opening", () => {
  test("a link stops at its expiry, also when it is cached", async () => {
    const { clock, servers } = fleet();
    const expiresAt = new Date(clock.now + 2000).toISOString();
    await create(servers[0]!, { url: LONG, alias: "sale", expiresAt });
    expect((await open(servers[0]!, "sale")).status).toBe(302);
    clock.now += 2000;
    expect((await open(servers[0]!, "sale")).status).toBe(410);
  });

  test("opens that miss together make one read", async () => {
    const { servers, store, shared } = fleet();
    await create(servers[0]!, { url: LONG, alias: "sale" });
    shared.down = true;
    const answers = await Promise.all(Array.from({ length: 50 }, () => open(servers[0]!, "sale")));
    expect(answers.every((a) => a.status === 302)).toBe(true);
    expect(store.reads).toBe(1);
  });

  test("a repeated unknown code reaches Postgres once", async () => {
    const { servers, store } = fleet(2);
    for (const server of [...servers, ...servers]) expect((await open(server, "nope")).status).toBe(404);
    expect(store.reads).toBe(1);
  });

  test("a visitor who arrives after the 201 never shares an older not-found", async () => {
    const { servers, store } = fleet(2);
    const answered = Promise.withResolvers<void>();
    store.beforeAnswer = () => answered.promise;

    const early = open(servers[1]!, "sale");
    await Bun.sleep(0);
    expect((await create(servers[0]!, { url: LONG, alias: "sale" })).status).toBe(201);
    const late = open(servers[1]!, "sale");
    answered.resolve();

    expect((await early).status).toBe(404);
    expect((await late).status).toBe(302);
  });

  test("reads over the cap get 503 and the rest are served", async () => {
    const { servers, store, shared } = fleet();
    const aliases = ["one", "two", "three", "four", "five", "six"];
    for (const alias of aliases) await create(servers[0]!, { url: LONG, alias });
    shared.down = true;
    const answered = Promise.withResolvers<void>();
    store.beforeAnswer = () => answered.promise;
    const opens = aliases.map((alias) => open(servers[0]!, alias));
    await Bun.sleep(0);
    answered.resolve();
    const answers = await Promise.all(opens);
    expect(answers.map((a) => a.status)).toEqual([302, 302, 302, 302, 503, 503]);
    expect(answers.at(-1)!.headers.get("retry-after")).toBe("1");
  });
});
