import { expect, test } from "bun:test";
import { Lease, Witness } from "./lease";

const LEASE_MS = 6000;

test("two regions never both hold the lease, whatever the delay on the way", () => {
  const witness = new Witness(LEASE_MS);
  const virginia = new Lease(LEASE_MS);
  // Virginia asks at 0 and the witness answers at 40: it counts from 40.
  const until = witness.ask("virginia", 40);
  expect(until).toBe(40 + LEASE_MS);
  virginia.granted(0);

  // The network splits. Iowa asks while the witness still counts Virginia's lease.
  expect(witness.ask("iowa", 3000)).toBeNull();
  expect(witness.ask("iowa", 40 + LEASE_MS - 1)).toBeNull();

  // Virginia stops at 6000 by its own count; Iowa gets the lease only after 6040.
  expect(virginia.holds(LEASE_MS - 1)).toBe(true);
  expect(virginia.holds(LEASE_MS)).toBe(false);
  const iowa = new Lease(LEASE_MS);
  const askedAt = 40 + LEASE_MS;
  expect(witness.ask("iowa", askedAt)).toBe(askedAt + LEASE_MS);
  iowa.granted(askedAt);
  expect(iowa.holds(askedAt)).toBe(true);
});

test("the holder renews its own lease while the other region waits", () => {
  const witness = new Witness(LEASE_MS);
  expect(witness.ask("virginia", 0)).toBe(LEASE_MS);
  expect(witness.ask("virginia", 1000)).toBe(1000 + LEASE_MS);
  expect(witness.ask("iowa", LEASE_MS + 1)).toBeNull();
  expect(witness.ask("iowa", 1000 + LEASE_MS)).toBe(1000 + 2 * LEASE_MS);
});
