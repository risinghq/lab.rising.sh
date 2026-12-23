---
title: Rate limiter
summary: One customer's script can slow an API for everyone. Count requests across 30 servers, refuse extras in milliseconds, and survive a lost counter.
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
- Out of scope: billing, attacks on the network itself, issuing keys.

Five questions change the design. Ask them, then state the answer you assume:

- **Who is limited?** One API key, or the network address when there is no key. A
  limit per customer would add the keys of one customer together.
- **Do all requests count the same?** No. A history download counts toward the
  key's limit, and toward a lower limit for downloads.
- **Over what time?** A minute, with short bursts allowed.
- **How strict is it?** One limit across all servers while the shared count works. A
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

- 99 of 100 checks take less than 5 ms, a tenth of what a request takes today.
- 50,000 checks a second across 1 million keys.
- One limit per key across all 30 servers, not one per server.
- The API keeps working when the count is lost. Each server then applies a rough
  limit of its own.

The load balancer sends each request to any server. A key with 100 requests a minute
can therefore reach all 30 of them. If each server counted alone, the key would get
3,000. That is the hard part: 30 servers must agree on one number, in a few
milliseconds.

## Core entities

```mermaid
erDiagram
  CUSTOMER ||--o{ API_KEY : owns
  PLAN ||--o{ API_KEY : "sets the default limit of"
  API_KEY ||--o| LIMIT_OVERRIDE : "may have"
  API_KEY ||--o| RECENT_USE : "has while active"
  LIMIT_OVERRIDE ||--o{ AUDIT_RECORD : "changes are logged in"
```

- **Plan:** the normal limit of a key.
- **Override:** another limit for one key, set by support. Delete it, and the plan
  applies again. Each change leaves an audit record, so support can see who raised a limit, and when.
- **Recent use:** what we remember about a key's last minute. It changes with every
  request, and losing it does little harm. The others change rarely and must not be
  lost.

## API

```mermaid
sequenceDiagram
  participant C as Client
  participant S as API server
  C->>S: GET /v1/forecast, Authorization: Bearer sk_42
  S-->>C: 200, 37 requests left
  C->>S: GET /v1/forecast (over the limit)
  S-->>C: 429, Retry-After: 1
```

- **Who is calling:** the key comes from `Authorization: Bearer <key>`.
- **Without a key:** count the address that our load balancer saw. It adds that
  address at the end of a header, `X-Forwarded-For`. Read the last entry only. The caller can
  write the ones before it.
- **Inside the server:** the check runs as middleware, code that every request passes before it
  reaches the handler. It is
  `check(caller, call) -> {allowed, limit, remaining, retryAfter}`.
- **Every response** says the limit and how much is left, in headers.
- **Over the limit:** `429 Too Many Requests` with `Retry-After: 1`, in seconds. The
  body repeats it as JSON, for people who read it in a log.
- **For support:** `PUT /admin/keys/{key}/limit` returns 200 and the new limit.
  `DELETE` on the same path removes the override and returns 204.

## Design: start with a counter for each minute

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer]
  subgraph S[API server, ×30]
    MW[Rate-limit middleware] --> H[API handler]
  end
  LB --> MW
  MW -->|add 1 to the count| R[(Redis)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class MW,R new
```

The servers need one count that all of them can reach quickly. Redis keeps it in
memory. Each key gets one counter for each minute, such as `sk_42:10:07`.

1. A request arrives. The middleware tells Redis to add 1 to the counter. This is the
   command `INCR`, and it returns the new number.
2. If the number is above the limit, the server answers 429, and the handler never
   runs.
3. Each counter deletes itself after two minutes.

This is a good answer, and many APIs need no more. Look at the moment when the minute
changes, though:

| Time     | The script sends | Counter       | Result        |
| -------- | ---------------- | ------------- | ------------- |
| 10:07:59 | 100 requests     | 100, in 10:07 | all 100 pass  |
| 10:08:00 | 100 requests     | 100, in 10:08 | all 100 pass  |
| 10:08:01 | 1 request        | 101, in 10:08 | refused       |

The limit is 100 a minute, and 200 passed within two seconds. Ask whether that hurts.
If the API can take it, stop here. We assume that it cannot, because one script in a
loop does exactly this.

## Design: give each key a bucket of tokens

**What is missing:** the counter forgets everything when the minute changes. We want a
count that recovers little by little.

Picture a bucket for each key. It holds 100 tokens. Each request takes one, and an
empty bucket means a refusal. New tokens drop in at a steady rate: 100 a minute is one
every 0.6 seconds, up to the 100 that fit.

| Time     | What happens                | Tokens left |
| -------- | --------------------------- | ----------- |
| 10:07:59 | The bucket is full          | 100         |
| 10:07:59 | 100 requests, all pass      | 0           |
| 10:08:00 | 100 more, 1 or 2 pass       | 0           |
| 10:08:06 | Quiet for 6 seconds         | 10          |
| 10:09:00 | Quiet for a minute          | 100         |

Nobody has to add the tokens one by one. Store two numbers: how many tokens were left,
and when. The next request works out how many have come back since.

This is called a [token bucket](../concepts/token-bucket.md). It also answers "when may
I try again?": in the time one token needs. That is 0.6 seconds here, and
`Retry-After` counts whole seconds, so it says 1.

A key that was quiet can still send 100 at once, and 100 more as the tokens come back.
That is about 200 in its first minute, but no longer within two seconds. For less, use
a smaller bucket.

A full bucket says the same as no bucket. So each one deletes itself after the time it
needs to fill, and quiet keys use no memory.

## Design: read and take in one step

**What is missing:** adding 1 was a single command. A bucket needs three steps: read the
tokens, compare, and write the new number. A second server can get in between.

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Redis
  participant B as Server B
  A->>R: how many tokens has sk_42?
  B->>R: how many tokens has sk_42?
  R-->>A: 1
  R-->>B: 1
  A->>R: store 0
  B->>R: store 0
  Note over A,B: both let their request through
```

One token was left, and two requests passed. We tried it with 30 servers at once, and
all 30 passed.

Redis can run a small script for us, written in a language called Lua. While a script
runs, Redis does nothing else. So the three steps move into one script, and each
server sends one call:

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Redis
  participant B as Server B
  A->>R: run take(sk_42)
  B->>R: run take(sk_42)
  R-->>A: allowed, 0 left
  R-->>B: refused, retry in 0.6 s
```

With the script, 1 of the 30 passed. It also reads the time from Redis, because the
clocks of 30 servers differ a little. See
[atomic check-and-set](../concepts/atomic-check-and-set.md).

> **Common mistake:** saying "Redis is fast, so this will not happen". The gap is
> small, and a script in a loop tries it thousands of times a second.

> **A good place to stop the first time.** This limiter gives each key one exact limit
> across 30 servers. Close the page and say it aloud. The next four designs make it fast
> enough for 50,000 requests a second.

## Design: split the keys over two Redis machines

**What is missing:** we have not checked that one Redis can do this.

- **Memory:** a bucket takes 124 bytes with its name. If all 1 million keys were
  active, that is 124 MB. One machine is enough.
- **Work:** Redis runs scripts one after another, on one core. We measured 50,000 a
  second, and they used 88% of that core. The slowest 1% of the checks took 5.7 ms,
  which misses our 5 ms.

So we use two, called shards. A hash of the key picks the shard. Every server works out
the same hash, so all requests of one key still meet at one bucket. With two shards,
the slowest 1% took 1.6 ms.

## Design: keep each key's limit in memory

**What is missing:** the script must know the limit. Plans and overrides are rows in
Postgres, and we do not want to read them 50,000 times a second.

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer]
  subgraph S[API server, ×30]
    MW[Rate-limit middleware] <--> LC[Limits, in memory for 60 s]
  end
  LB --> MW
  MW -->|take one token| R[(Redis shard for the key)]
  LC -.->|not in memory| PG[(Postgres: plans, overrides)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class LC,PG new
```

Each server keeps the limits it has used for 60 seconds. It looks for an override first,
and then for the plan. It sends the limit to the script with each call, so Redis stores
no limits.

## Design: tell every server about a changed limit

**What is missing:** support lowers a limit during an incident, and a server may use the
old one for up to a minute. We promised a few seconds.

```mermaid
flowchart TB
  ST[Support tool] --> AS[Admin service]
  AS -->|1. override and audit record| PG[(Postgres)]
  AS -->|2. send the key's name| CH{{Channel: limit changes}}
  CH -.->|3. forget this key| LC[Limits in memory, ×30]
  LC -->|4. next request reads again| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class ST,AS,CH new
```

Redis can also pass messages on. Every API server listens to one channel. The admin
service saves the change, and then sends the key's name on the channel. Each server
forgets that key, and its next request reads the new limit.

A message is lost when a server is not connected at that moment. So a server forgets all
its limits each time it connects again. The 60 seconds stay as a last guard. See
[per-node caches and invalidation](../concepts/per-node-caches.md).

## Design: remember a refusal

**What is missing:** the script in a loop sends 5,000 requests a second. The bucket
refuses nearly all of them, and each refusal still costs one call to Redis.

A refusal comes with a time: no token before 0.6 seconds have passed. So the server
writes "sk_42 is refused until then" in its own memory. Until that moment it answers
429 without asking Redis.

Each server remembers alone, so each of the 30 asks once for each new token. In our
simulation, that cut the calls for this key from 5,000 a second to 51.

> **A good place for a second stop.** The design now does everything the requirements ask on
> a normal day. Try the first questions of the drill, which are about this part. The deep
> dives below are for the bad days, and each one stands alone.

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

- **What breaks:** each key has two buckets, one for all requests and one for downloads.
  The code takes a token from the first, and then asks the second. That one refuses 90
  requests, and their 90 tokens are gone. The customer pays for requests that were
  never served.
- **Fix:** one script gets both buckets. It reads them, and takes a token from
  each only when each has one. Both buckets must be on the same shard, so the hash uses
  only the key's name.
- **Cost:** the script does more work for a download.

The server then remembers which limit refused, not only the key. A key that
is out of downloads can still ask for forecasts.

## Deep dive: limit locally when Redis is gone

Redis stops answering in the busiest hour. The network drops the calls, so no error
comes back either.

- **What breaks:** the wait. Every request waits for Redis, and the servers run out of
  connections. Customers who are far from their limit get errors too. We stopped Redis
  for ten seconds, and half of the requests waited longer than 5 seconds.
- **First fix, a timeout:** give up on a check after 5 ms. Requests go on, but each one
  still loses those 5 ms and holds a connection.
- **Second fix, stop asking:** after many timeouts in a row, the server stops calling
  Redis. Every few seconds it lets one request try. If that one gets an answer, all the
  others may ask again. This is called a circuit breaker. With it, the wait fell to
  0.07 ms.

```mermaid
stateDiagram-v2
  state "Closed: ask Redis" as Closed
  state "Open: do not ask" as Open
  state "Half-open: one request tries" as HalfOpen
  [*] --> Closed
  Closed --> Open: many timeouts
  Open --> HalfOpen: after a pause
  HalfOpen --> Closed: Redis answers
  HalfOpen --> Open: still nothing
```

The server must now decide alone. It could refuse everyone, which is called failing
closed. Then our limiter has taken the API down. It could let requests through, which is
called failing open. We fail open, with one guard: each server keeps a bucket for each
key in its own memory.

How large should that bucket be? It depends on the load balancer:

| Load balancer hands out | Local bucket   | What goes wrong                                                        |
| ----------------------- | -------------- | ---------------------------------------------------------------------- |
| Each request            | limit / 30     | Little. 1% of the requests of good customers were refused              |
| Each connection         | the full limit | A key on all 30 servers can use 30 times its limit until Redis is back |

Take care with the second row. A client that keeps one connection open stays on one
server. We gave each server a thirtieth of the limit, and sent it such a client. It
sent only half of its limit, and 88% of its requests were refused. With the full limit
that does not happen. We did not measure that version.

- **Cost:** the limit is no longer exact until Redis is back.
- **Tell someone.** Customers notice nothing, so call the person on duty when a breaker
  has been open for a minute.

The breaker makes the outage cheap. A copy of Redis that takes over makes it short. A
complete answer has both. See
[when a dependency fails](../concepts/dependency-failure.md).

## What we measured

We ran 30 copies of the API server and one real Redis with 1 million keys on one 24-core
machine:

| Question                                               | Measured                                                                      |
| ------------------------------------------------------ | ----------------------------------------------------------------------------- |
| Without the script, how often is the last token spent? | 30 of 30 requests passed. With the script, 1                                  |
| Do refused downloads use up the key's other limit?     | No. Of 300 at once, 10 passed, and the key lost 10 tokens                     |
| How long does the check take for 99 of 100 requests?   | 5.7 ms at 50,000 a second with one Redis, and 1.6 ms with two                 |
| What does a second limit cost?                         | A download takes about 40% more of Redis's core than a forecast               |
| How fast does a changed limit reach every server?      | Less than 1 ms for 99 of 100 changes                                          |
| How fast is a lost change message repaired?            | 56 ms after the connection came back                                          |
| Is a share of 1/30 a safe fallback?                    | **Only when each request is balanced.** 12% passed for a key whose requests all reach one server |

The servers shared one machine, so add your network's round trip to each check.

We measured the remembered refusals in a simulation with a fake clock. One key sent
5,000 requests a second, and 50 keys sent 1 a second:

| Question                                        | Measured                                     |
| ----------------------------------------------- | -------------------------------------------- |
| Are other keys affected?                        | No. 100% of their requests were allowed      |
| How close is the runaway key held to its limit? | 199 allowed against a budget of 200          |
| How many calls to Redis does that key cost?     | 51 a second, against 5,000 without           |

> **Common mistake:** describing what one server does as if there were only one. "One
> call to Redis for each wait" is one per server, 30 in all. Multiply every cache, pool
> or counter by the number of servers before you state its effect.

## Other designs that work

- **The counter for each minute.** Keep the first design, read the limits again each
  minute, and let everything through while Redis is down. Pick it when 200 in two seconds
  harm nothing and a changed limit can wait a minute. Ask before you give these up.
- **Check at a gateway.** One layer in front of every service does the check, so
  no service needs the middleware. Pick it when many services share the limits.
  It adds a network call and one more thing that can fail. With one API, middleware is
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

"A caller is an API key, or an address when there is no key. 30 servers must share one
count, so it lives in Redis. A counter for each minute is the simplest, but it lets
twice the limit through when the minute changes. So each key has a token bucket. A
script in Redis refills it and takes one token as a single step, so two servers cannot
spend the same one. A costly call has a second bucket, and the script takes from both or
from neither. A refused caller gets a 429 with a retry time, and each server remembers
the refusal, so a script in a loop stops loading Redis. Limits live in Postgres and stay
in memory for a minute, with a message when support changes one. A server
waits 5 ms for Redis at most. After many timeouts in a row a circuit breaker opens, and each
server limits alone. The API stays
up, and we accept a less exact limit until Redis returns."

## Built and measured

We built this design and measured it on one machine, with up to four Redis
processes. The copy that takes over is designed and not measured. The code, the results
and the guesses the numbers proved wrong are in the
[rate limiter experiment](../../../../experiments/rate-limiter/).

## Go further

[More on the rate limiter](../further/rate-limiter.md) grows to a million requests a second,
and settles two details of the API: the headers, and callers with a whole block of
addresses.
