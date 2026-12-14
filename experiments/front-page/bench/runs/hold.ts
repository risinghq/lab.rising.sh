import { FINAL } from "../designs";
import type { Lab } from "../lab";
import { probe } from "../probe";
import { requestsPerSecond } from "../traffic";

/** A million people, each on a connection, for five minutes while an editor publishes a post every ten seconds. */
export const hold = (lab: Lab) =>
  probe(lab, FINAL, {
    perSecond: requestsPerSecond(1_000_000),
    connections: 1_000_000,
    seconds: 300,
    publishEvery: 10,
  });
