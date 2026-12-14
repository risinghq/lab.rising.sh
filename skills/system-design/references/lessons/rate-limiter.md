---
title: Design a rate limiter
summary: One customer's script can slow an API for everyone. Count each key's requests across 30 servers, refuse the extra ones in milliseconds, and keep the API up when the counter is down.
---

# Worked example: a rate limiter for a public API

## The problem

A company sells weather data through an API, and each plan allows some number of
requests a minute. One customer's script gets stuck in a loop, and everyone
else's requests become slow.

- Scale: 1 million keys and 30 API servers. The busiest hour brings 50,000
  requests a second.
- Limits: a top plan of 10,000 requests a minute.
- Today: 50 ms per request.
- Out of scope: billing, DDoS defence, issuing keys, requests without a key.

Four questions change the design. Ask them, then state the answer you assume:

- **What is limited?** One API key. A limit per customer would add the keys of
  one customer together.
- **Over what time?** A minute, with short bursts allowed.
- **How strict is it?** One limit across all servers while the store works. A
  small overshoot is fine during an outage.
- **What does a refusal look like?** A 429 at once, with the time to retry. We
  do not queue the request.

In the steps below, **Met** marks what our first answer got right, and
**Missed** marks what it left out.

## Functional requirements

- A customer's requests are checked against their key's limit before the API
  handles them.
- A customer over the limit gets 429 at once, with when to retry.
- Every response tells the customer what the limit is and how much is left.
- The plan a customer pays for sets the limit of their keys.
- Support can change the limit of one key, and it applies a few seconds later.

> **Met:** each requirement names its user and action, and the problem states
> what is out of scope.

## Non-functional requirements

- 99 of 100 checks take less than 5 ms.
- 50,000 checks a second across 1 million keys.
- One limit per key across all 30 servers, not one per server.
- The API keeps working when the store of the counts is down. Each server then
  applies a rough limit of its own.

Arithmetic: a bucket is two numbers, 116 bytes with its Redis key. If all 1
million keys were active at once, that is 116 MB. One Redis process runs 50,000
scripts a second at 81% of its core. Two or three shards leave room for a busy
day.

> **Met:** each quality has a number, and the memory figure comes from the
> scale.

## Core entities

```mermaid
erDiagram
  CUSTOMER ||--o{ API_KEY : owns
  PLAN ||--o{ API_KEY : "sets the default limit of"
  API_KEY ||--o| LIMIT_OVERRIDE : "may have"
  API_KEY ||--o| BUCKET : "has while active"
  LIMIT_OVERRIDE ||--o{ AUDIT_RECORD : "changes are logged in"
```

API key, customer, plan, limit override, audit record, bucket, and the
rate-limit decision each check returns.

> **Missed:** customer, plan and override. Two requirements need them: the plan
> sets the limit, and support can change it for one key. List the entities that
> hold settings too, and not only the ones each request touches.

## API

```mermaid
sequenceDiagram
  participant C as Client
  participant S as API server
  C->>S: GET /v1/orders, Authorization: Bearer sk_42
  S-->>C: 200, 37 requests left
  C->>S: GET /v1/orders (101st in the minute)
  S-->>C: 429, Retry-After: 1
```

- Identity: the key comes from `Authorization: Bearer <key>`.
- Middleware: `check(key) -> {allowed, limit, remaining, retryAfter}`.
- Every response: `RateLimit-Policy: "key";q=100;w=60` gives the quota and its
  window in seconds. `RateLimit: "key";a=37;w=22` gives the requests available
  now and the seconds they cover. This is the syntax of an
  [IETF draft](https://datatracker.ietf.org/doc/draft-ietf-httpapi-ratelimit-headers/),
  which is not a standard yet. Many APIs still send `X-RateLimit-Remaining`.
- Over the limit: `429 Too Many Requests` with `Retry-After: 1`. The body repeats
  both numbers as JSON, for people who read it in a log.
- Admin: `PUT /admin/keys/{key}/limit` with `{capacity, rate}` returns 200
  and the new limit. `DELETE` removes the override and returns 204. `GET`
  returns the effective limit and its source, plan or override.

> **Met:** rate-limit headers on every response, a 429 with a retry time, and admin
> paths that name the resource.

> **Missed:** where the key is read from. Every check depends on it, so say it
> here.

## Design: take a token before the handler

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer]
  subgraph S[API server, ×30]
    MW[Rate-limit middleware] --> H[API handler]
  end
  LB --> MW
  MW -->|take one token, Lua| R[(Redis shard for the key)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class MW,R new
```

Middleware runs before the handler. It runs a token-bucket Lua script on the
Redis shard that owns the key. The script refills the bucket from Redis
`TIME`, takes one token and writes it back.

Why a token bucket: a fixed one-minute window lets 200 requests through in two
seconds across a minute boundary. A sliding log is exact but stores one entry
per request, so the runaway key costs the most. The bucket stores two numbers
and gives the retry time directly: `(1 - tokens) / rate`. See
[token bucket and window counters](../concepts/token-bucket.md).

> **Missed:** cleanup. Each bucket now expires once it would be full again,
> because a full bucket and a missing one give the same answer. Only keys
> active within one refill period hold memory.

## Design: remember a refusal in memory

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer]
  subgraph S[API server, ×30]
    MW[Rate-limit middleware] --> H[API handler]
    MW <--> RC[Refused-until cache]
  end
  LB --> MW
  MW -->|take one token, Lua| R[(Redis shard for the key)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class RC new
```

On a refusal the middleware answers 429 with `Retry-After` and remembers
"refused until t" in memory. The runaway key's next requests are refused on
that server with no Redis call.

> **Met:** the runaway client no longer reaches the handler or loads Redis
> with every request.

## Design: cache each key's limit for a minute

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer]
  subgraph S[API server, ×30]
    MW[Rate-limit middleware] --> H[API handler]
    MW <--> LC[Caches: refused keys, limits for 60 s]
  end
  LB --> MW
  MW -->|take one token, Lua| R[(Redis shard for the key)]
  LC -.->|miss| PG[(Postgres: plans, overrides)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class LC,PG new
```

Postgres holds plans, key-to-plan and overrides. The limit cache resolves the
override first, then the plan, and keeps each key for 60 seconds. The script
takes the limit as an argument, so Redis never stores it.

## Design: push a changed limit to every server

```mermaid
flowchart TB
  ST[Support tool] --> AS[Admin service]
  AS -->|1. override + audit row| PG[(Postgres)]
  AS -->|2. publish key| CH{{Limit changes}}
  CH -.->|drop key| LC[Limit cache, ×30]
  LC -->|3. next miss| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class ST,AS,CH new
```

The request path stays as it was, so this diagram shows only the change. The
support tool calls the admin service. It writes the override, records an
audit row, and publishes the key on a limit-changes channel. Every API server
drops that key from its cache, and the next request reads the new limit. A
lowered limit clamps the saved tokens, with no reset. See
[per-node caches and invalidation](../concepts/per-node-caches.md).

Redis does not keep a published message for a server that is away. So a server
drops its whole limit cache each time its connection to the channel comes back.
In our build that repaired a lost message after 56 ms. The 60 s TTL is for a
failure that nobody notices.

> **Met:** the push applies a change within a second, and the 60 s TTL bounds
> the damage of a lost message.

## Deep dive: check and take in one script

A key has one request left in this minute. Two of its requests reach two servers
in the same millisecond, and both are allowed.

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

- **What breaks:** server B reads the count before server A has stored its new
  one, so both spend the same last token. With 30 servers it can be spent 30
  times.
- **Fix:** the check and the take are one Lua script, which Redis runs alone,
  and all of a key's requests hash to one shard. The last token is spent once.
- **Cost:** every check is a network round trip to one shard.

See [atomic check-and-set](../concepts/atomic-check-and-set.md).

> **Met:** the mechanism, the fix and its cost.

## Deep dive: limit locally when Redis is gone

Redis stops answering in the busiest hour. Every request waits for it, the
servers run out of connections, and customers who are far from their limit get
errors too.

```mermaid
stateDiagram-v2
  [*] --> Closed
  Closed --> Open: calls time out
  Open --> HalfOpen: after a cool-down
  HalfOpen --> Closed: probe answers
  HalfOpen --> Open: probe fails
```

- **What breaks:** the wait. We stopped Redis for ten seconds, and half of the
  requests waited longer than 5 seconds.
- **Fix:** a 5 ms timeout and a circuit breaker. The wait fell to 0.07 ms,
  because an open breaker does not call Redis at all. Each server then limits
  alone, with a bucket in its own memory. A half-open probe closes the breaker
  when Redis answers.
- **Cost:** the limit is no longer exact, and you choose in which direction.

The local bucket needs a size, and the right one depends on the load balancer:

| Load balancer hands out | Local bucket | What goes wrong |
| --- | --- | --- |
| Each request | limit / 30 | Little. 1% of the requests of good customers were refused |
| Each connection | the full limit | A key on all 30 servers can use 30 times its limit until Redis is back |

We ran limit / 30 in both cases. A customer whose requests all arrived at one
server sent half of their limit, and 88% of it was refused. That is the outage
we wanted to prevent. A bucket of the full limit avoids it, and we did not
measure that version.

Failing open is quiet: customers notice nothing, so someone has to be told. Page
the on-call engineer when the breaker has been open for a minute, and count the
requests allowed by the local fallback.

See [when a dependency fails](../concepts/dependency-failure.md).

> **Met:** fail fast, then fail open with a stated risk.

> **Missed:** making the outage rarer. A replica that takes over makes the
> outage shorter. A complete answer has all three: fail fast, fail open or
> closed, and redundancy.

## Claims and measurement

We ran 30 gateways and one real Redis with 1 million keys on one 24-core
server:

| Claim | Measured |
| --- | --- |
| Two calls let the last token be spent 30 times | 30 of 30 requests passed. With the script, 1 |
| The check adds less than 5 ms for 99 of 100 requests | 3.6 ms at 50,000 a second, and 15 ms at 75,000 |
| A changed limit reaches every server within a second | 1 ms for 99 of 100 changes |
| The share of 1/30 is a safe fallback | **Only when each request is balanced.** 12% of a pinned key's requests passed |

The servers shared one machine, so add your network's round trip to each check.

The refusal cache we measured in a simulation with a fake clock. One key sent
5,000 requests a second, and 50 keys sent 1 a second:

| Claim | Measured |
| --- | --- |
| Other keys unaffected | 100% of their requests allowed |
| Runaway key held within 1% | 199 allowed against a budget of 200 |
| Runaway costs about one store call per retry period | **51 a second**, against 5,000 without the cache |

> **Missed:** the last claim. The refusal cache lives on each of the 30
> servers, so each one checks Redis once per retry period: 30 times the claim.
> It still cuts the runaway key's store load by 99%. Multiply every per-node
> mechanism by the node count before you claim its effect.

## A simpler answer

Grind, the site this question comes from, has an example design. It is simpler
than this one:

- A fixed one-minute counter per key, with a two-minute expiry.
- Limits refreshed from Postgres every minute, with no push.
- Fail open with no local fallback.

It states its costs. A burst at the window edge can pass twice the limit. A
change takes up to a minute. Limits stop applying while Redis is down. Both
designs meet the requirements. Pick the simpler one unless a requirement
needs the extra mechanism.

## Other designs that work

- **Check at a gateway.** One layer in front of every service does the check, so
  no service needs the middleware. Pick it when many services share the limits.
  It adds a hop and one more thing that can fail. With one API, middleware is
  enough.
- **Send each key to one limiter.** A router hashes the key, and the server that
  owns it counts in memory. There is no Redis call. When servers come or go,
  some keys move and start with a full bucket. The router now has to track which
  servers are alive.
- **Count locally and sync.** Each server counts alone and shares totals every
  second. The check is as fast as memory, but a burst across servers passes the
  limit until the next sync. Pick it when the limit protects capacity and need
  not be exact.

## Say it in a minute

"Every request carries an API key. Middleware on each server runs one Lua script
on the Redis shard that owns the key. The script refills a token bucket and takes
one token as a single step, so 30 servers share one limit. A refused key gets a
429 with a retry time, and each server remembers the refusal, so a runaway
client stops loading Redis. Limits live in Postgres and are cached for a minute,
with a push when support changes one. If Redis is slow for 5 ms, a circuit
breaker opens and each server limits alone. Our load balancer spreads every
request, so each server applies 1/30 of the limit. The API stays up, and we
accept a less exact limit until Redis returns."

## How this lesson was made

Grind, by Lycana, marked our first answer, and most of the **Missed** notes come
from there. Then we built the design and measured our own claims. Two were
wrong: the cost of a runaway key, and the safe share of 1/30. The code and all
the numbers are in the
[rate limiter experiment](../../../../experiments/rate-limiter/).
