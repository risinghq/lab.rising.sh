import { expect, test } from "bun:test";
import { readPoints } from "./points.ts";

const ANSWER =
  "- Token bucket in Redis\n\n- Fail closed when Redis is down\nReturn 429 over the limit";

const after = (speech: string, changes: object, answer = ANSWER) =>
  readPoints(
    { answer, speech },
    {
      stop_reason: "end_turn",
      content: [{ type: "text", text: JSON.stringify({ points: [], removals: [], ...changes }) }],
      usage: { input_tokens: 0, output_tokens: 0 },
    },
  )?.answer;

const point = (quote: string, text = quote, replaces = 0) => ({
  points: [{ quote, text, replaces }],
});

test("a change touches only the line it names", () => {
  expect(
    after(
      "change the second one, we fail open",
      point("we fail open", "Fail open when Redis is down", 2),
    ),
  ).toBe("- Token bucket in Redis\n\n- Fail open when Redis is down\nReturn 429 over the limit");
  expect(
    after("drop the last point", { removals: [{ quote: "drop the last point", line: 3 }] }),
  ).toBe("- Token bucket in Redis\n\n- Fail closed when Redis is down");
  expect(after("add a replica for each shard", point("add a replica for each shard"))).toBe(
    `${ANSWER}\n- add a replica for each shard`,
  );
});

test("a point holds only what the reader said", () => {
  const speech = "so we shard the counters by key";
  const written = (text: string) => after(speech, point("we shard the counters by key", text), "");
  expect(written("Sharding counters by key")).toBe("- Sharding counters by key");
  expect(written("Shard counters by key over 16 nodes")).toBe("- we shard the counters by key");
  expect(written("Shard counters by consistent hashing")).toBe("- we shard the counters by key");
});

test("a misheard word can become the term it sounds like, and no other", () => {
  const speech = "we fail open when release is down";
  const written = (text: string) => after(speech, point(speech, text), "");
  expect(written("Fail open when Redis is down")).toBe("- Fail open when Redis is down");
  expect(written("Fail open when Kafka is down")).toBe(`- ${speech}`);
});

test("words that nobody said change nothing", () => {
  expect(after("we use a queue", point("we use Kafka"))).toBeUndefined();
  expect(
    after("we use a queue", { removals: [{ quote: "remove the first point", line: 1 }] }),
  ).toBeUndefined();
});
