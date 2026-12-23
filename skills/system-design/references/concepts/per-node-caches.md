---
title: Per-node caches and invalidation
family: reads
summary: A cache on every server does its work once per server. Tell the servers when a value changes, let every copy end after a while, and count the work of all servers together.
---

# Per-node caches and invalidation

A service on 30 servers reads a small value on every request, such as the rate limit
of a customer. Reading it from the database each time would add a round trip to each
of 50,000 requests a second. So each server keeps a copy in its memory. That raises two questions: how a change reaches
every copy, and what the cache's effect really is across the fleet.

## One shared cache, or a copy in each server

Use one shared cache when the values do not fit in the memory of a server, or when
all servers must see a change at once. Keep a copy in each server when the values
are few, are read often and may be some seconds old.

## Freshness: push and TTL together

```mermaid
flowchart LR
  S[Support tool] --> A[Admin service]
  A -->|1. new limit| D[(Limits DB)]
  A -->|2. changed key| C[Channel]
  C -->|3. drop the key| G[Caches of 30 API servers]
  G -.->|4. read again| D
```

- A TTL alone (refresh every 60 s) is simple and bounds staleness, but a
  change takes up to a minute.
- A push alone (pub/sub invalidation) applies a change within a second, but a
  missed message leaves a server stale forever.
- Both: the push gives speed, the TTL bounds the damage of a lost message.

Pass the limit to the store with every check rather than storing it there,
so a changed limit applies to the existing state with no reset.

## Multiply by N

A cache on each of N servers does its work N times. The rate-limiter design
claimed that a local "refused until" cache cuts a runaway key's store calls
to about one per retry period. The period was about 0.6 seconds, so the claim was 1.7
calls a second. The measurement found 51, because each of the 30 servers checked once
per period.

```mermaid
xychart-beta
  title "Runaway key: measured store calls are 30 times the claim"
  x-axis ["Claimed", "Measured, 30 servers"]
  y-axis "Calls per second" 0 --> 60
  bar [1.7, 51]
```

Without the cache the key made 5,000 calls a second, so the cache still
removed 99% of the load. The design was sound and the claim was wrong. Before stating any per-node mechanism's effect (a cache, a
counter, a breaker, a local fallback), multiply it by the node count.

## In the interview

Multiply by the number of servers before you give a number. "Each of my 30 servers
keeps its own copy, so the store sees up to 30 reads each time the key expires,
not one. Changes arrive as messages, and the TTL covers a message that gets lost."
