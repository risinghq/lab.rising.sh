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

`src/` holds the decision logic, with the store, clock and network faked:

- `bucket.ts`: the pure token bucket, `take(state, limit, now)`.
- `store.ts`: an in-memory store standing in for the Redis script. A bucket
  expires once it would be full again.
- `limits.ts`: the per-server limit cache, override before plan, 60 s TTL.
- `gateway.ts`: the middleware. It reads the key from `Authorization`,
  checks it, and answers 401, 429 or passes the request on.

`bun test` drives seven behaviours through `Gateway.handle`. `bun run
simulate` runs 30 gateways for 120 s: one key at 5,000 requests a second, 50
keys at 1 a second, and the runaway key's limit lowered at 60 s. It writes
`results.json` and the chart below.

## Measurements

![The runaway key never went over its budget](charts/runaway-budget.svg)

| Claim | Measured |
| --- | --- |
| Other keys unaffected | 100% of their requests allowed |
| Runaway key held within 1% | 199 allowed against a budget of 200 |
| A lowered limit applies at once | 10 allowed against 10 after the change |
| A runaway key costs about one store call per retry period | 51 a second, against 5,000 without the cache |

The last claim was wrong by a factor of 30. Each of the 30 servers keeps its
own refusal cache, so each checks Redis once per retry period. The cache still
removes 99% of the runaway key's load.

The simulation applies a limit change synchronously, so it does not measure
pub/sub delay.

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
replica is in the design only, since the build fakes the store.

## Lesson

A cache, counter or breaker on each of N servers does its work N times. State
its effect for all the servers together, or the measurement will.
