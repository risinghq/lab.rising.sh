import { Book, fillsFor } from "../../src/book";
import { play, streamOf, TradeSum } from "../../src/stream";
import { spawnFollower, spawnPrimary } from "../durable/spawn";
import type { Lab } from "../lab";
import { ARRIVALS_PER_SECOND, KILL_AFTER_MS, ROUNDS, SILENCE_MS } from "../settings";

const PORT = 15700;

/**
 * Kills the engine mid-stream with no warning and lets the copy take over.
 * Counts how long that took, whether an order its sender heard back about
 * is gone, and whether the copy's trades match one thread's over the same orders.
 */
export async function failover(lab: Lab) {
  const stock = lab.stocks[0]!;
  const stream = streamOf(stock.stream);
  const events = Math.min(stream.count, Math.ceil((ARRIVALS_PER_SECOND * KILL_AFTER_MS) / 1000) * 2);
  const rounds = [];
  for (let round = 0; round < ROUNDS; round++) {
    const port = PORT + round;
    const follower = await spawnFollower(lab.cpus.postgres, port, `${lab.directory}/copy.journal`, events, stream.ids, true);
    let confirmed = 0;
    let killedAt = 0;
    const primary = spawnPrimary(lab.cpus.app, stock.path, port, `${lab.directory}/primary.journal`, events, (message) => {
      if (message.confirmed !== undefined) confirmed = Math.max(confirmed, message.confirmed);
      if (message.started !== undefined) {
        setTimeout(() => {
          killedAt = performance.timeOrigin + performance.now();
          primary.kill("SIGKILL");
        }, KILL_AFTER_MS);
      }
    });
    const takeover = await follower.takeover;
    await primary.exited;
    await follower.child.exited;
    if (killedAt === 0) throw new Error("the primary finished before it was killed: raise the events");
    rounds.push({
      takeoverMs: takeover.tookOverAt - killedAt,
      confirmed,
      held: takeover.durable,
      lost: Math.max(0, confirmed - takeover.durable),
      sameTrades: sameAsOneThread(stream, takeover.applied, takeover),
    });
  }
  return { symbol: stream.symbol, perSecond: ARRIVALS_PER_SECOND, silenceMs: SILENCE_MS, killAfterMs: KILL_AFTER_MS, rounds };
}

function sameAsOneThread(stream: ReturnType<typeof streamOf>, events: number, copy: { trades: number; shares: number; sum: number }): boolean {
  const sum = new TradeSum();
  play(stream, Book.create(stream.ids), fillsFor(stream.ids), 0, events, (_, fills) => sum.add(fills));
  return sum.trades === copy.trades && sum.shares === copy.shares && sum.sum === copy.sum;
}
