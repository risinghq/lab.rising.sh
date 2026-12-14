---
title: Design a rate limiter
summary: Hold each API key to its request limit, and tell clients when to slow down.
source: https://grind.lycana.ai/questions/rate-limiter
started: 2026-12-11
status: done
lesson: Multiply every per-node mechanism by the node count before you claim its effect.
---

## Brief

The problem is Grind's, at junior level. A company sells access to an API, and
every customer calls it with a key. One customer's script got stuck in a loop,
sent thousands of requests a second, and the API became slow for everyone.

Give each key its own limit. A client that passes it gets a clear refusal that
says when to come back. The limit depends on the customer's plan, and support
can change it for one customer.

## Design

[The full design](agent-design.md) came before any reference answer. In short:

- A token bucket per key, in a Redis cluster sharded by key. One Lua script
  refills, takes and writes, using Redis `TIME`.
- Each API server remembers "refused until t" for a key it refused, so a
  runaway key's next requests cost no Redis call.
- Plans and overrides live in Postgres. Each server caches a key's limit for
  60 s, and a pub/sub message drops it on change.
- Every response carries `RateLimit` and `RateLimit-Policy` headers. A refusal
  is a 429 with `Retry-After`.
- If Redis fails, a 5 ms timeout and a breaker fail open to a local bucket of
  limit / 30.

The [lesson](../../skills/system-design/references/lessons/rate-limiter.md) goes
through the design step by step, with diagrams.

## Build

`src/` holds the limiter:

- `bucket.ts`: the pure token bucket, `take(state, limit, now)`.
- `redis-store.ts`: the same bucket as a Lua script in Redis. `store.ts` keeps
  it in memory for the simulation. A bucket expires once it would be full
  again.
- `guarded-store.ts`: the 5 ms timeout and the breaker.
- `limits.ts` and `limit-changes.ts`: the per-server limit cache, override
  before plan, 60 s TTL, and the pub/sub message that drops a key from it.
- `gateway.ts`: the middleware. It reads the key from `Authorization`,
  checks it, and answers 401, 429 or passes the request on.

Two programs measure it:

- `bun run simulate` runs 30 gateways for 120 s with the clock and the store
  faked: one key at 5,000 requests a second, 50 keys at 1 a second, and the
  runaway key's limit lowered at 60 s.
- `bun run measure` runs 30 gateways against a real Redis with 1 million keys.
  It takes the same checks to 125,000 a second, then stops Redis for ten
  seconds, once by freezing it and once by killing it.

## Measurements

The real runs used a 24-core server (AMD EPYC 7B13), twice. Where the two
sittings differ, the table gives both.

| Claim in the first draft of the lesson | Measured |
| --- | --- |
| Without the script, the last token can be spent 30 times | Yes. 30 of 30 requests passed in two calls, and 1 in the script |
| 99 of 100 checks take less than 5 ms at 50,000 a second | Yes. p99 was 3.6 and 3.3 ms, with one Redis process |
| 50,000 a second need a small Redis cluster | **Wrong.** One process does it, at 81% of a core |
| A bucket takes about 100 bytes | 116 bytes, or 140 as a hash. 1 million keys take 116 MB |
| A changed limit applies within a second | p99 was 1.1 and 0.6 ms on one machine |
| A lost message leaves the old limit for up to 60 s | **Wrong** when the connection is what failed. The new limit applied after 56 ms |
| The local limit of 1/30 only hurts a key that lands unevenly | True, and it hurts badly. 12% of such a key's requests passed |
| A runaway key costs about one store call per retry period | **Wrong.** 51 a second, against 5,000 without the cache |

### One Redis process is enough until about 50,000 checks a second

| Checks a second | p50 | p99 | Later than 5 ms | Redis core |
| --- | --- | --- | --- | --- |
| 10,000 | 0.32 ms | 0.65 ms | 0.00% | 19% |
| 25,000 | 0.29 ms | 0.92 ms | 0.07% | 47% |
| 50,000 | 0.25 ms | 3.6 ms | 0.35% | 81% |
| 75,000 | 1.3 ms | 15 ms | 5.1% | 100% |
| 100,000 | 20 ms | 225 ms | 98% | 100% |

These are the numbers of the first sitting. Redis runs scripts on one core. Up
to 50,000 a second it keeps up, and above 75,000 the checks queue. A cluster is
still the right answer for the problem, for another reason: a process at 81%
has no room for a busy day, and two of them leave half of each free.

### The limit of 1/30 refuses good customers on one server

Redis stopped for ten seconds. Each key below sends half of what its limit
allows, so no request should be refused.

| While Redis is down | Wait, p50 | Requests that passed, key on every server | Key on one server |
| --- | --- | --- | --- |
| No guard | 5.3 s | 100% | 100% |
| 5 ms timeout | 5.1 ms | 99% | 12% |
| Timeout and breaker | 0.07 ms | 99% | 12% |

The wait goes away as the lesson says. The fallback is the problem. A client
that keeps one connection open stays on one server, when the load balancer
hands out connections and not requests. That server gives it 1/30 of its
limit. The refusals also outlive the outage, because a server remembers
"refused until t": in the ten seconds after Redis came back, 12% of these
requests were still refused after a freeze, and 33 to 35% after a crash.

So the share fits a load balancer that spreads each request. With any other,
give each server the full limit, and accept that a key on every server can use
it 30 times until Redis is back.

### A lost message is repaired by the reconnect

We cut the pub/sub connection of all 30 servers and changed a limit before any
was back. All 30 missed the message. Each one drops its whole cache when it
connects again, so all had the new limit after 56 ms. The 60 s TTL is for the
failures nobody notices.

### The refusal cache works on each server alone

![The runaway key never went over its budget](charts/runaway-budget.svg)

In the simulation the runaway key passed 199 requests against a budget of 200,
and every request of the other keys passed. The key still cost 51 store calls
a second, 30 times our claim. Each of the 30 servers keeps its own refusal
cache, so each checks Redis once per retry period. The cache still removes 99%
of the runaway key's load.

### What these numbers do not show

- Redis and the gateways shared one machine. A real network adds its own round
  trip to every check, often 0.2 to 1 ms.
- The full limit on each server is our conclusion from the numbers above. We
  did not run it.
- No replica took over. Redis started again by itself after ten seconds.

## Comparison

Grind's example design is simpler:

- A fixed one-minute counter per key.
- Limits refreshed from Postgres every minute, with no push.
- Fail open with no local fallback.

It names its own costs. A burst at the minute edge can pass twice the limit.
A change takes up to a minute. No limit applies while Redis is down.

Grind also marked our design. It had left out three things:

- where the API key is read from;
- how buckets are cleaned up;
- a Redis replica, so an outage is shorter, not only survived.

The code now reads the key from `Authorization` and expires idle buckets. The
replica is in the design only.

## Lesson

A cache, counter or breaker on each of N servers does its work N times, and a
limit divided by N holds only for traffic that is spread over all N. State the
effect for all the servers together, and ask how the traffic reaches them.
