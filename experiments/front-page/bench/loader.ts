import { runLoader } from "@lab/bench-kit/loader";
import { type Newest, newestPostAt, Traffic } from "./traffic";

await runLoader<Newest>(({ index, traffic: newest }) => {
  const traffic = new Traffic(index + 1);
  return (elapsedMs) => traffic.next(newestPostAt(elapsedMs, newest));
});
