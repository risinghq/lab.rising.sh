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
- Limits: from 100 requests a minute on the free plan to 10,000 on the largest.
- Costly calls: a history download costs far more than a forecast. The free plan
  allows 10 of them a minute.
- Without a key: anyone may try the forecast, 10 times a minute.
- Today: 50 ms per request.
- Out of scope: billing, DDoS defence, issuing keys.

Five questions change the design. Ask them, then state the answer you assume:

- **Who is limited?** One API key, or the network address when there is no key. A
  limit per customer would add the keys of one customer together.
- **Do all requests count the same?** No. A history download counts toward the
  key's limit, and toward a lower limit for downloads.
- **Over what time?** A minute, with short bursts allowed.
- **How strict is it?** One limit across all servers while the store works. A
  small overshoot is fine during an outage.
- **What does a refusal look like?** A 429 at once, with the time to retry. We
  do not queue the request.

## Functional requirements

- A customer's requests are checked against their key's limit before the API
  handles them.
- A costly kind of call has a second, lower limit. A request passes only when
  every limit on it allows it.
- A request without a key is counted by the address it comes from.
- A customer over the limit gets 429 at once, with when to retry.
- Every response tells the customer what the limit is and how much is left.
- The plan a customer pays for sets the limit of their keys.
- Support can change the limit of one key, and it applies a few seconds later.

## Non-functional requirements

- 99 of 100 checks take less than 5 ms.
- 50,000 checks a second across 1 million keys.
- One limit per key across all 30 servers, not one per server.
- The API keeps working when the store of the counts is down. Each server then
  applies a rough limit of its own.

Arithmetic: a bucket is two numbers, 124 bytes with its Redis key. If all 1
million keys were active at once, that is 124 MB. One Redis process needs 88% of
its core for 50,000 scripts a second. Two shards take half each, which leaves room
for a busy day.

## Core entities

```mermaid
erDiagram
  CUSTOMER ||--o{ API_KEY : owns
  PLAN ||--o{ API_KEY : "sets the default limit of"
  API_KEY ||--o| LIMIT_OVERRIDE : "may have"
  API_KEY ||--o| BUCKET : "has while active"
  LIMIT_OVERRIDE ||--o{ AUDIT_RECORD : "changes are logged in"
```

A request touches only its key and its bucket. The other entities hold
settings, and two requirements need them: the plan sets the limit, and support
can change it for one key with an override. Each change leaves an audit record.

## API

```mermaid
sequenceDiagram
  participant C as Client
  participant S as API server
  C->>S: GET /v1/forecast, Authorization: Bearer sk_42
  S-->>C: 200, 37 requests left
  C->>S: GET /v1/forecast (101st in the minute)
  S-->>C: 429, Retry-After: 1
```

- Identity: the key comes from `Authorization: Bearer <key>`. Every check
  depends on it, so name where it is read before anything else.
- Without a key: count the address that our load balancer saw. It adds that
  address at the end of `X-Forwarded-For`. The client can write the entries
  before it. A server that trusts the first one lets a script pick a new address
  for each request. For IPv6 count the first 64 bits, because one customer has all
  the addresses below them.
- Middleware: `check(caller, call) -> {allowed, limit, remaining, retryAfter}`.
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
and gives the retry time directly: `(1 - tokens) / rate`.

The bucket has its price too. After a quiet minute a key can send 100 at once and
100 more as they return, so about 200 in that minute. For a hard 100, use a
smaller bucket and a slower refill. See
[token bucket and window counters](../concepts/token-bucket.md).

A million buckets left forever would fill Redis with keys nobody uses. The
script sets each bucket to expire once it would be full again, because a full
bucket and a missing one give the same answer. Only keys active within one
refill period hold memory.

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

The bucket stops the runaway key at the handler, but each of its requests still
runs a script on Redis. At 5,000 requests a second, one broken script costs as
much Redis time as thousands of good customers.

On a refusal the middleware answers 429 with `Retry-After` and remembers
"refused until t" in memory. The runaway key's next requests are refused on
that server with no Redis call.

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

## Deep dive: take from every limit or from none

A free key may make 100 requests a minute, and 10 of them may be downloads. Its
script asks for 100 downloads in half a second. Ten pass. Then the customer's app
asks for one forecast and gets a 429.

```mermaid
flowchart LR
  D[Download with sk_42] --> S{Does each bucket<br/>have a token?}
  S -->|yes| T[Take one from each]
  S -->|no| N[Take nothing:<br/>429 with the longer wait]
```

- **What breaks:** the code takes a token for the key, and then asks the download
  limit. That limit refuses 90 requests, and their 90 tokens are gone. The
  customer pays for requests that were never served.
- **Fix:** one script gets both buckets. It reads them, and takes a token from
  each only when each has one. Redis Cluster runs a script only on keys in the
  same hash slot, so the names share a
  [hash tag](https://redis.io/docs/latest/operate/oss_and_stack/reference/cluster-spec/#hash-tags):
  `limit:{sk_42}:all` and `limit:{sk_42}:history`.
- **Cost:** the script does more work for a download, and all the buckets of a
  key stay on one shard.

The refusal cache then remembers the limit that refused, not the key. A key that
is out of downloads can still ask for forecasts.

## Deep dive: spread a million checks over many shards

The API grows to 1 million requests a second on 600 servers. One Redis process
runs about 50,000 checks a second, on one core, before they start to queue.

```mermaid
flowchart LR
  S[API servers, ×600] --> H{Hash of the caller}
  H -->|sk_42| A[(Shard 1:<br/>all buckets of sk_42)]
  H -->|sk_77| B[(Shard 2)]
  H -->|203.0.113.9| C[(Shard 40)]
```

- **What breaks:** one Redis. Checks arrive faster than it can run them, so each
  one waits behind all the others.
- **Fix:** more [shards](../concepts/sharding.md), with half of each core free. At
  25,000 checks a second each, a million needs 40. A hash of the caller picks the
  shard, so every server asks the same one, and one script still reaches all the
  caller's buckets.
  We ran one to four shards at 25,000 checks a second each. The busiest Redis
  used 46% to 61% of its core, so the load does split.
- **Cost:** there are 40 machines to run, each with a replica. When you add one,
  nearly all callers move if the shard is `hash % N`. With consistent hashing or
  fixed slots about one in 41 does. Each caller that moves starts with a full
  bucket, which gives it one extra burst.

More shards do not help with one busy key. Its limit is counted in one place, so
all its checks go to one shard. Two things keep that load small:

- The largest plan allows 10,000 requests a minute, or 167 a second. That is
  little for a shard.
- The servers answer the refusals from memory. But each server remembers alone.
  With 600 of them, up to 600 may ask for each token that returns.

A dead shard takes a fortieth of the callers with it. Give each server one
circuit breaker for each shard, or that fortieth opens the breaker for everyone.
The next deep dive says what a server does then.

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

| Load balancer hands out | Local bucket   | What goes wrong                                                        |
| ----------------------- | -------------- | ---------------------------------------------------------------------- |
| Each request            | limit / 30     | Little. 1% of the requests of good customers were refused              |
| Each connection         | the full limit | A key on all 30 servers can use 30 times its limit until Redis is back |

We ran limit / 30 in both cases. A customer whose requests all arrived at one
server sent half of their limit, and 88% of it was refused. That is the outage
we wanted to prevent. A bucket of the full limit avoids it, and we did not
measure that version.

Failing open is quiet: customers notice nothing, so someone has to be told. Page
the on-call engineer when the breaker has been open for a minute, and count the
requests allowed by the local fallback.

See [when a dependency fails](../concepts/dependency-failure.md).

The breaker makes the outage cheap. A Redis replica that takes over makes it
short. A complete answer has all three: fail fast, choose to fail open or
closed, and keep a replica ready.

## What we measured

We ran 30 gateways and one real Redis with 1 million keys on one 24-core
server:

| Question                                               | Measured                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Without the script, how often is the last token spent? | 30 of 30 requests passed. With the script, 1                                  |
| Do refused downloads use up the key's other limit?     | No. Of 300 at once, 10 passed, and the key lost 10 tokens                     |
| How long does the check take for 99 of 100 requests?   | 5.7 ms at 50,000 a second with one Redis, and 1.6 ms with two                 |
| What does a second limit cost?                         | A download takes about 40% more of Redis's core than a forecast               |
| How fast does a changed limit reach every server?      | Less than 1 ms for 99 of 100 changes                                          |
| Is a share of 1/30 a safe fallback?                    | **Only when each request is balanced.** 12% of a pinned key's requests passed |

The servers shared one machine, so add your network's round trip to each check.

The refusal cache we measured in a simulation with a fake clock. One key sent
5,000 requests a second, and 50 keys sent 1 a second:

| Question                                        | Measured                                     |
| ----------------------------------------------- | -------------------------------------------- |
| Are other keys affected?                        | No. 100% of their requests were allowed      |
| How close is the runaway key held to its limit? | 199 allowed against a budget of 200          |
| How many store calls does the runaway key cost? | 51 a second, against 5,000 without the cache |

The refusal cache lives on each of the 30 servers, so each one asks Redis once
per retry period. That still cuts the runaway key's load on Redis by 99%.

> **Common mistake:** describing a per-server mechanism as if there were one
> server. "One store call per retry period" is one per server, 30 in all.
> Multiply every per-node cache, pool or counter by the node count before you
> state its effect.

## A simpler answer

A simpler design gives up two requirements. Ask if you may:

- A fixed one-minute counter per key, with a two-minute expiry.
- Limits refreshed from Postgres every minute, with no push.
- Fail open with no local fallback.

It states its costs. A burst at the window edge can pass twice the limit. A
change takes up to a minute, not a few seconds. Nothing limits while Redis is
down. Pick it if the interviewer accepts both.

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

"A caller is an API key, or an address when there is no key. Middleware on each
server runs one Lua script on the Redis shard that owns the caller. The script
refills a token bucket and takes one token as a single step, so 30 servers share
one limit. A costly call has a second bucket, and the script takes from both or
from neither. A refused caller gets a 429 with a retry time, and each server
remembers the refusal, so a runaway client stops loading Redis. Limits live in
Postgres and are cached for a minute, with a push when support changes one. When
Redis stops answering within 5 ms, a circuit breaker opens and each server limits
alone. Our load balancer spreads every request, so each server applies 1/30 of
the limit. The API stays up, and we accept a less exact limit until Redis
returns."

## Built and measured

We built this design and measured it on one machine, with up to four Redis
processes. The forty shards, the replicas and the loss of one shard among several
are designed and not measured. The code, the results and the guesses the numbers
proved wrong are in the
[rate limiter experiment](../../../../experiments/rate-limiter/).
