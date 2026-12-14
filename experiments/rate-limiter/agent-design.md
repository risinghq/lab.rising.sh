# The design before the build

An AI model, Claude Opus 5.5, wrote this before anyone read a reference answer.
The [experiment](README.md) says what held and what did not.

## Algorithm: token bucket per key

Each API key has a bucket with a capacity (the burst a client may send at once)
and a refill rate (the sustained requests per second its plan allows). A
request takes one token. An empty bucket means the request is over the limit.

A token bucket fits this brief better than a fixed window. A fixed window lets
a client send twice its limit across a window boundary, which is exactly what a
runaway script does. A sliding-window log is exact but stores one timestamp per
request, so the runaway key would cost the most memory. The bucket stores two
numbers per key: tokens left and the time it last refilled.

The bucket also gives the retry time directly. When a request is refused, the
next token arrives in `(1 - tokens) / rate` seconds.

## Where the counts live

The API runs on several servers, so the buckets live in one shared store: a
Redis cluster sharded by key. One Lua script reads the bucket, refills it from
elapsed time, takes a token and writes it back. The script runs atomically, so
two servers cannot both spend the last token. The script uses Redis `TIME`, not
the API server's clock, so clock drift between servers does not change the
result. Each bucket expires after it has been full for a while, so idle keys
cost nothing.

The limiter runs in the API gateway, before any request reaches the services.
A refused request costs one Redis call and no backend work.

## The runaway client

The runaway key sends thousands of requests a second. Each one is a Redis call
to the same shard, so the limiter itself could become the slow path for every
key on that shard. To prevent this, a gateway that refuses a key remembers the
refusal in memory until the retry time. Further requests from that key are
refused locally, with no Redis call. The cost of a runaway client then falls on
the gateway's memory, not the shared store.

## Changing limits

Limits come from the plan, and support can set an override per key. Both live
in the main database; the effective limit is the override when one exists,
otherwise the plan's limit. Gateways cache the effective limit per key for 60
seconds. When support saves an override, the change is published on a Redis
channel and every gateway drops that key from its cache, so the new limit
applies within a second. The 60-second cache bounds how stale a limit can be
if a message is missed.

The bucket script receives capacity and rate as arguments on every call, so a
changed limit applies to the existing bucket with no reset. A lowered limit
clamps the stored tokens to the new capacity.

## The response

Every response carries the limit state, so a well-behaved client can slow
down before it is refused:

```
RateLimit-Policy: 100;w=1
RateLimit: limit=100, remaining=37, reset=1
```

A refused request gets `429 Too Many Requests` immediately, with
`Retry-After: <seconds>` and a short JSON body naming the limit and the retry
time. The client is never left waiting on a queue or a timeout.

## When the limiter fails

If Redis is unreachable, the gateway fails open with a local fallback: each
gateway enforces the key's limit divided by the number of gateways, in memory.
Customers keep working, and a runaway client is still held near its limit.
Failing closed would turn a limiter outage into an API outage, which is worse
than the problem the limiter solves.

## What the build should measure

1. With one key sending 5,000 requests a second and nine keys at their normal
   rate, the nine keys see no added latency and no refusals.
2. The runaway key is held to its limit within 1%, and every refusal carries a
   correct `Retry-After`.
3. Redis calls from the runaway key drop to about one per retry period once
   the local refusal cache applies.
4. A limit changed by support applies within a second.
