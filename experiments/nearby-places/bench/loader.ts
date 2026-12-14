import { runLoader } from "@lab/bench-kit/loader";
import { type Asked, pathOf } from "./queries";

export interface Traffic {
  /** A JSON file with the searches to send. */
  queries: string;
}

await runLoader<Traffic>(({ index, traffic }) => {
  const queries: Asked[] = require(traffic.queries);
  const requests = queries.map((query) =>
    Buffer.from(`GET ${pathOf(query)} HTTP/1.1\r\nHost: site\r\n\r\n`),
  );
  // Each process starts at its own place in the list.
  let at = Math.floor(index * requests.length * 0.618);
  return () => requests[at++ % requests.length]!;
});
