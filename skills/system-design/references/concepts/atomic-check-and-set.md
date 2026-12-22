---
title: Atomic check-and-set
family: counting
summary: Why shared counters let extra requests through, and how one atomic step on one shard fixes it.
---

# Atomic check-and-set

A limit shared by 30 servers lives in one store. Each server checks the count
and updates it. Done as two calls, that check-then-update is a race.

## The race

A key may send 100 requests a minute and has sent 99. Its next two requests reach
two servers in the same millisecond. Server B asks for the count before server A
has stored its new one, so both get 99, and both allow the request. With more
servers, more requests can pass on that one last place.

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Store
  participant B as Server B
  A->>R: GET count
  B->>R: GET count
  R-->>A: 99
  R-->>B: 99
  A->>R: SET count 100
  B->>R: SET count 100
  Note over A,B: Both allowed. Limit 100, yet 101 passed.
```

## The fix: one step in the store that owns the state

Move the decision into the store, as one operation it runs alone:

- A counter: `INCR` returns the new count atomically; compare it after.
- A token bucket: a Lua script that reads, refills, takes and writes. Redis
  runs one script at a time, so no two requests see the same token.
- A row in SQL: put the condition in the write, as in
  `UPDATE rides SET driver = 7 WHERE id = 1 AND driver IS NULL`. One row changed
  means you won. Zero means someone was first.
- A unique index, when only one row may exist.
- `SELECT … FOR UPDATE`, when the decision needs several reads.

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Redis shard for sk_42
  participant B as Server B
  A->>R: EVAL take(sk_42)
  B->>R: EVAL take(sk_42)
  R-->>A: allowed, 0 left
  R-->>B: refused, retry in 0.6 s
```

Use the store's clock (Redis `TIME`) inside the script, not each server's, so
clock drift between servers cannot hand out extra tokens.

## Shard by the key

In a cluster, every request for one key must reach the same shard, or two
shards each keep their own count. Shard by the key (a Redis hash tag such as
`{sk_42}`). The cost is that one hot key loads one shard; a local refusal
cache on each server keeps a runaway key from doing that while it is refused.

## What it costs

Every check is a network round trip, about 1 ms within a region, so the
timeout must sit inside the latency budget. Local counters synced later avoid
the round trip but let each server allow its own share, which is the
"limit per server, not per key" failure.

## In the interview

Say that the check and the write are one step, and where that step runs. "The
script reads the count and adds one inside Redis, so two servers cannot both
take the last place. I shard by the key of the limit, and each check costs one
round trip, about 1 ms."
