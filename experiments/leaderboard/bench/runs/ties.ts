import { recordMany } from "../../src/board";
import { MAX_POINTS, packed, SECOND_BITS, unpacked } from "../../src/score";
import type { Lab } from "../lab";
import { SEASON_SECONDS } from "../settings";

const KEY = "ties";
const PLAYERS = 100_000;
const POINTS = 100;

/** Whether points and time left share one score without breaking the order. */
export async function ties(lab: Lab) {
  const client = lab.redis.client;
  const highest = packed(MAX_POINTS, 2 ** SECOND_BITS - 1);
  let refused = 0;
  for (const [points, secondsLeft] of [
    [MAX_POINTS + 1, 0],
    [0, 2 ** SECOND_BITS],
    [-1, 0],
  ] as const)
    try {
      packed(points, secondsLeft);
    } catch {
      refused++;
    }

  // Few point values, so most players tie on points and only the time left orders them.
  let state = 7;
  const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
  const players = Array.from({ length: PLAYERS }, (_, i) => ({
    id: i + 1,
    score: packed(Math.floor(next() * POINTS), Math.floor(next() * SEASON_SECONDS)),
  }));
  await client.send("DEL", [KEY]);
  for (let i = 0; i < players.length; i += 10_000) await recordMany(client, KEY, players.slice(i, i + 10_000));
  const listed = (await client.send("ZREVRANGE", [KEY, "0", "-1", "WITHSCORES"])) as unknown[];
  const scores = pairs(listed).map(([, score]) => unpacked(Number(score)));
  let outOfOrder = 0;
  for (let i = 1; i < scores.length; i++) {
    const [a, b] = [scores[i - 1]!, scores[i]!];
    if (b.points > a.points || (b.points === a.points && b.secondsLeft > a.secondsLeft)) outOfOrder++;
  }
  await client.send("DEL", [KEY]);

  // A wider points field leaves less than a double holds exactly.
  const wide = 2 ** 31 * 2 ** SECOND_BITS;
  return {
    highestScore: highest,
    highestIsExact: highest === Number.MAX_SAFE_INTEGER,
    refusedOutOfRange: refused,
    players: PLAYERS,
    listed: scores.length,
    outOfOrder,
    widePointsCollapse: wide + 1 === wide,
  };
}

/** ZREVRANGE WITHSCORES answers as flat pairs in RESP2 and as nested pairs in RESP3. */
function pairs(listed: unknown[]): [unknown, unknown][] {
  if (Array.isArray(listed[0])) return listed as [unknown, unknown][];
  const out: [unknown, unknown][] = [];
  for (let i = 0; i < listed.length; i += 2) out.push([listed[i], listed[i + 1]]);
  return out;
}
