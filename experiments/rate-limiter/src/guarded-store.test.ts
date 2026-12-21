import { describe, expect, test } from "bun:test";
import type { Decision } from "./bucket";
import { GuardedStore } from "./guarded-store";
import type { BucketStore, NamedLimit } from "./store";

const limits: NamedLimit[] = [{ name: "all", capacity: 10, rate: 1 }];
const yes: Decision[] = [{ allowed: true, remaining: 9, retryAfter: 0, reset: 1 }];

/** A store that a test turns off and on. It counts the calls that reach it. */
class Switch implements BucketStore {
  mode: "up" | "down" | "hangs" = "up";
  calls = 0;

  take(): Promise<Decision[]> {
    this.calls++;
    if (this.mode === "up") return Promise.resolve(yes);
    if (this.mode === "down") return Promise.reject(new Error("refused"));
    return new Promise(() => {});
  }
}

function guarded(timeout = 0.005) {
  const clock = { now: 0 };
  const store = new Switch();
  const guard = new GuardedStore(store, () => clock.now, { timeout, failures: 5, pause: 1 });
  const fails = async (times: number) => {
    for (let i = 0; i < times; i++) await expect(guard.take("a", limits)).rejects.toThrow();
  };
  return { clock, store, guard, fails };
}

describe("a guarded store", () => {
  test("stops calling after five failures in a row, and one call a second tries again", async () => {
    const { clock, store, guard, fails } = guarded();
    store.mode = "down";
    await fails(20);
    expect(store.calls).toBe(5);

    clock.now = 1;
    await fails(20);
    expect(store.calls).toBe(6);

    store.mode = "up";
    await fails(1);
    clock.now = 2;
    expect(await guard.take("a", limits)).toEqual(yes);
    expect(await guard.take("a", limits)).toEqual(yes);
    expect(store.calls).toBe(8);
  });

  test("keeps calling when a success comes between failures", async () => {
    const { store, guard, fails } = guarded();
    for (let round = 0; round < 3; round++) {
      store.mode = "down";
      await fails(4);
      store.mode = "up";
      await guard.take("a", limits);
    }
    expect(store.calls).toBe(15);
  });

  test("gives up on a store that never answers", async () => {
    const { store, fails } = guarded(0.001);
    store.mode = "hangs";
    await fails(6);
    expect(store.calls).toBe(5);
  });
});
