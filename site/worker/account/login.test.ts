import { afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { Database, type SQLQueryBindings } from "bun:sqlite";
import type { AccountSummary, LoginResult } from "../../shared/account.ts";
import type { Env } from "../env.ts";
import type { Account as AccountObject } from "./account.ts";

/** The storage of one Durable Object, kept in memory. */
class Storage {
  #db = new Database(":memory:");
  #values = new Map<string, unknown>();

  sql = {
    exec: (query: string, ...values: SQLQueryBindings[]) => {
      if (values.length === 0 && query.trim().startsWith("CREATE")) {
        this.#db.exec(query);
        return { toArray: () => [], one: () => undefined };
      }
      const rows = this.#db.query(query).all(...values);
      return { toArray: () => rows, one: () => rows[0] };
    },
  };

  transactionSync = (work: () => void) => this.#db.transaction(work)();
  get = async (key: string) => this.#values.get(key);
  put = async (key: string, value: unknown) => void this.#values.set(key, value);
  setAlarm = async () => {};
  deleteAll = async () => {
    this.#db = new Database(":memory:");
    this.#values.clear();
  };
}

await mock.module("cloudflare:workers", () => ({
  DurableObject: class {
    constructor(
      readonly ctx: unknown,
      readonly env: unknown,
    ) {}
  },
}));
const { Account } = await import("./account.ts");
const { Claim } = await import("./claim.ts");
const { Ticket } = await import("../ticket.ts");
const { account } = await import("./handler.ts");

type ObjectClass = new (ctx: never, env: never) => object;

function namespace(Kind: ObjectClass, env: object) {
  const objects = new Map<string, object>();
  return {
    newUniqueId: () => crypto.randomUUID(),
    idFromName: (name: string) => name,
    idFromString: (id: string) => id,
    get(id: string) {
      const known = objects.get(id);
      if (known) return known;
      const made = new Kind({ storage: new Storage() } as never, env as never);
      objects.set(id, made);
      return made;
    },
  };
}

function makeEnv(): Env {
  const env = {
    PACE: { limit: async () => ({ success: true }) },
    GITHUB_CLIENT_ID: "app",
    GITHUB_CLIENT_SECRET: "app-secret",
  };
  return Object.assign(env, {
    ACCOUNT: namespace(Account, env),
    CLAIM: namespace(Claim, env),
    TICKET: namespace(Ticket, env),
  }) as unknown as Env;
}

const ORIGIN = "https://lab.test";

/** One browser: it keeps its cookies and calls the Worker's real entry point. */
class Browser {
  cookies = new Map<string, string>();

  async #send(route: string, init: RequestInit): Promise<Response> {
    const headers = new Headers(init.headers);
    headers.set("cookie", [...this.cookies].map((pair) => pair.join("=")).join("; "));
    const request = new Request(`${ORIGIN}/api/account/${route}`, { ...init, headers });
    const response = await account(request, env, route.split("?")[0]!);
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value) this.cookies.set(name!, value);
      else this.cookies.delete(name!);
    }
    return response;
  }

  post(route: string, body: object = {}): Promise<Response> {
    const headers = { origin: ORIGIN, "content-type": "application/json" };
    return this.#send(route, { method: "POST", headers, body: JSON.stringify(body) });
  }

  /** Goes to GitHub and answers with the `state` that GitHub hands back. */
  async leave(route = "login/start"): Promise<string> {
    const { url } = await (await this.post(route, { provider: "github" })).json<{ url: string }>();
    return new URL(url).searchParams.get("state")!;
  }

  async comeBack(state: string, user: number): Promise<LoginResult> {
    const query = new URLSearchParams({ code: String(user), state });
    const response = await this.#send(`github/callback?${query}`, { method: "GET" });
    expect(response.status).toBe(303);
    return response.headers.get("location")!.replace("/account/#github=", "") as LoginResult;
  }

  async login(user: number, route?: string): Promise<LoginResult> {
    return this.comeBack(await this.leave(route), user);
  }

  async openWithPasskey(id = crypto.randomUUID() as string): Promise<void> {
    const object = env.ACCOUNT.get(env.ACCOUNT.idFromString(id)) as unknown as AccountObject;
    const token = await object.open({ id: `key-${id}`, publicKey: new Uint8Array(1), counter: 0 });
    this.cookies.set("__Host-lab", `${id}.${token}`);
  }

  /** The id of the account this browser is signed in to. */
  get account(): string | undefined {
    return this.cookies.get("__Host-lab")?.split(".")[0];
  }

  async logins(): Promise<string[]> {
    const response = await this.post("summary");
    return (await response.json<AccountSummary>()).logins.map(({ provider }) => provider);
  }
}

/** GitHub, where the code of a login is the number of the user it is for. */
async function github(input: string | URL | Request, init?: RequestInit): Promise<Response> {
  const url = String(input);
  if (url === "https://github.com/login/oauth/access_token") {
    const form = init!.body as URLSearchParams;
    const known = form.get("client_secret") === "app-secret" && form.get("code_verifier");
    return Response.json(known ? { access_token: form.get("code") } : { error: "refused" });
  }
  if (url === "https://api.github.com/user") {
    const token = new Headers(init!.headers).get("authorization")!.replace("Bearer ", "");
    return Response.json({ id: Number(token), login: "someone" });
  }
  throw new Error(`Unexpected call to ${url}`);
}

let env: Env;

beforeEach(() => {
  env = makeEnv();
  spyOn(globalThis, "fetch").mockImplementation(github as typeof fetch);
  spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => mock.restore());

test("a new user makes an account only by accepting, and gets back to it", async () => {
  const laptop = new Browser();
  expect(await laptop.login(7)).toBe("new");
  expect(laptop.account).toBeUndefined();
  expect((await laptop.post("login/create")).status).toBe(200);
  expect(await laptop.logins()).toEqual(["github"]);

  const phone = new Browser();
  expect(await phone.login(7)).toBe("in");
  expect(phone.account).toBe(laptop.account!);
  expect((await phone.post("login/create")).status).toBe(400);
});

test("a login connected to a passkey account opens that account elsewhere", async () => {
  const laptop = new Browser();
  await laptop.openWithPasskey();
  expect(await laptop.login(7, "login/connect")).toBe("connected");

  const phone = new Browser();
  expect(await phone.login(7)).toBe("in");
  expect(phone.account).toBe(laptop.account!);

  expect((await laptop.post("login/disconnect", { provider: "github" })).status).toBe(200);
  expect(await new Browser().login(7)).toBe("new");
});

test("a callback signs in only the browser that left, once, with its own state", async () => {
  const reader = new Browser();
  await reader.login(7);
  await reader.post("login/create");

  const cases: Record<string, (browser: Browser) => Promise<LoginResult>> = {
    "another state": async (browser) => {
      await browser.leave();
      return browser.comeBack("made-up", 7);
    },
    "another browser": async (browser) => browser.comeBack(await new Browser().leave(), 7),
    "a used state": async (browser) => {
      const state = await browser.leave();
      const cookies = new Map(browser.cookies);
      await browser.comeBack(state, 8);
      browser.cookies = cookies;
      return browser.comeBack(state, 7);
    },
  };
  for (const [name, attempt] of Object.entries(cases)) {
    const browser = new Browser();
    expect(await attempt(browser), name).toBe("failed");
    expect(browser.account, name).toBeUndefined();
  }
});

test("a connection lands only in the account that asked for it", async () => {
  const browser = new Browser();
  await browser.openWithPasskey();
  const state = await browser.leave("login/connect");
  await browser.openWithPasskey();
  expect(await browser.comeBack(state, 7)).toBe("failed");
  expect(await browser.logins()).toEqual([]);
});

test("a login opens one account until that account is deleted", async () => {
  const first = new Browser();
  await first.login(7);
  await first.post("login/create");

  const second = new Browser();
  await second.openWithPasskey();
  expect(await second.login(7, "login/connect")).toBe("taken");
  expect(await second.logins()).toEqual([]);

  await first.post("delete");
  expect(await second.login(7, "login/connect")).toBe("connected");
});

test("the last way in stays", async () => {
  const browser = new Browser();
  await browser.login(7);
  await browser.post("login/create");
  await browser.post("login/disconnect", { provider: "github" });
  expect(await browser.logins()).toEqual(["github"]);
  expect(await new Browser().login(7)).toBe("in");
});
