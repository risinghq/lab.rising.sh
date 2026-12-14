import { runLoader } from "@lab/bench-kit/loader";
import { seeded } from "@lab/bench-kit/random";

export interface Visits {
  /** The page from the list, or gathered from Postgres. */
  way: "feed" | "gather";
  /** People who open their feed, all equally often. */
  from: number;
  to: number;
}

await runLoader<Visits>(({ index, traffic: { way, from, to } }) => {
  const random = seeded(index + 1);
  return () => {
    const person = from + Math.floor(random() * (to - from + 1));
    return Buffer.from(`GET /${way}/${person} HTTP/1.1\r\nhost: feed\r\n\r\n`);
  };
});
