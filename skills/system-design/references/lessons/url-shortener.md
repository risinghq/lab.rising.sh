---
title: Design a URL shortener
summary: Short codes that never collide, redirects that skip the database, and one viral link that gets more traffic than all the others.
---

# Worked example: a URL shortener

## The problem

A person pastes a long URL and gets a short one, such as `sho.rt/x7Kp2qR`.
Anyone who opens the short URL lands on the original.

- Scale: 1 billion stored links. People open 100 million a day, and create one
  link for every 100 they open.
- Out of scope: click analytics, sign-up and accounts.

Four questions change the design. Ask them, then state the answer you assume:

- **Does the same long URL always get the same code?** No. Each create makes a
  new link, so two people can set different expiry times on one URL.
- **Can a link's destination change?** No. A link is written once, so a cached
  copy of its URL is never wrong.
- **Must codes be hard to guess?** They should not run in order. A short code is
  still not a password: anyone who has it can open it.
- **What happens after expiry?** The link stops at its time, and its code is not
  used again.

In the steps below, **Met** marks what our first answer got right, and
**Missed** marks what it left out.

## Functional requirements

- A creator turns a long URL into a short one.
- A visitor opens a short URL and lands on the original.
- A creator can choose the code themselves, and a date when the link stops.

## Non-functional requirements

- A redirect takes under 100 ms at p99, measured at our servers.
- Every code leads to exactly one link.
- A link works as soon as its creator receives it, and is not lost afterwards.
- One link can draw 50,000 opens a second without slowing the others.
- Redirects keep working when Redis fails, and popular ones when Postgres
  fails.

Arithmetic: 100 million opens over 86,400 seconds is about 1,160 a second on
average. One create per 100 opens is 12 creates a second. At 500 bytes a link,
1 billion links is 500 GB before indexes and replicas. The averages are small.
The hard number is the 50,000 opens a second on one code, which is our own
assumption for a viral link.

> **Met:** every quality has a number, including the viral link and what a
> creator can rely on after the 201.

## Core entities

```mermaid
erDiagram
  CREATOR ||--o{ LINK : creates
  ID_BLOCK ||--o{ LINK : "supplies codes for"
  LINK {
    string code PK
    string long_url
    string creator_id
    timestamp created_at
    timestamp expires_at
  }
```

- **Link:** the code, the long URL, who made it and an optional expiry.
- **Creator:** the owner, taken from the session.
- **Id block:** a range of numbers that one server may turn into codes.

An alias is a code the creator chose. It sits in the same column as generated
codes, so one unique constraint covers both.

> **Met:** one table decides who owns a code, with no separate list of aliases
> to keep in step.

## API

- `POST /urls` with `{url, alias?, expiresAt?}` returns
  `201 {code, shortUrl, expiresAt}`. The creator comes from the session.
- It returns `400` for a bad URL, alias or date, and `409` when the alias is
  taken.
- `GET /{code}` returns `302` with the long URL in `Location`, `404` for an
  unknown code and `410` for an expired one.

Two checks belong at creation. Accept only `http` and `https` URLs, so nobody
shortens a `javascript:` link. Refuse aliases that match the site's own paths,
such as `urls` or `login`.

> **Met:** identity from the session, and a status code for each way a request
> can fail.

## Design: make codes from leased numbers

```mermaid
flowchart LR
  C[Creator] --> LB[Load balancer] --> U[URL service, ×20]
  U -->|lease 1,000 numbers| A[(Id allocator)]
  U -->|insert link| P[(Postgres: links)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class U,A,P new
```

1. The service checks the URL and the expiry date.
2. It takes the next number from a block it leased earlier.
3. It shuffles the number with a keyed one-to-one function and writes the
   result in base62. The codes stay unique and stop running in order.
4. It inserts the link, then answers 201.

Seven base62 characters give 62^7, about 3.5 trillion codes. That is 3,500
times the links we store. See [unique ids at scale](../concepts/unique-ids.md).

> **Missed:** the first diagram had two sources of ids, a database sequence and
> an allocator. A reader could not tell which one made the code. Keep one.

## Design: ask Redis first, then Postgres

```mermaid
flowchart LR
  V[Visitor] --> LB[Load balancer] --> U[URL service, ×20]
  U -->|1. get code| R[(Redis)]
  U -.->|2. on a miss| P[(Postgres: links)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class R new
```

The service asks Redis first. On a miss it reads Postgres and stores the link
in Redis with a time to live of one day. See
[read-through caching](../concepts/read-through-caching.md).

Expect about 75% of opens to find their link in Redis, which leaves 290 reads a
second for Postgres. Our first draft guessed 95%. Opens spread over many links
that few people share, and a link opened once a week has left a one-day cache
before its next open. A 30-day entry reaches 90% and needs about twelve times the memory.
These rates come from a model in which the link at rank *n* gets 1/*n* of the
opens of the first. A small load test agreed with the model.

The answer is a `302`. Browsers may store a `301` without being told to,
because [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.4.2)
lets caches keep it by default. A browser that kept the redirect would skip
our expiry check. A `302` is stored only when the response says so. The cost
is one request to us for every click.

## Design: check the expiry on every open

```mermaid
flowchart LR
  V[Client] --> LB[Load balancer] --> U[URL service, ×20]
  U -->|link, expiry| R[(Redis)]
  U -.->|on a miss| P[(Postgres: links, unique code)]
  U --> E[Check the expiry: 302 or 410]
  classDef new fill:#dbeafe,stroke:#2563eb
  class E new
```

An alias goes straight into the insert. If the code is taken, Postgres refuses
the row and the service answers 409. Looking first and inserting second would
leave a gap where two creators both see the alias free.

The cached entry holds `expiresAt`, and every open compares it with the clock,
on a cache hit as well as a miss.

Do not end the cache entry when the link expires. People keep opening a
campaign's links after the campaign ends. Without an entry, each of those opens
reads Postgres to learn that the link is over. In our test, 2,000 opens a second
on expired links sent 1,340 reads a second to Postgres. With the entry kept for
its normal day, Redis answered them and Postgres saw none.

> **Met:** expiry is checked on cache hits too.

> **Missed:** the diagram drew the expiry check twice, once per path. Draw one
> decision that every lookup passes through.

## Deep dive: no two links share a code

Twenty servers create links at once. A creator also asks for the alias
`SprSale`, which the generator will reach next week.

```mermaid
sequenceDiagram
  participant S as URL service
  participant P as Postgres
  S->>P: INSERT code SprSale
  P-->>S: unique violation, an alias has it
  Note over S: take the next number in the block
  S->>P: INSERT code x7Kp2qR
  P-->>S: stored
```

- **What breaks:** random seven-character codes would start to collide after
  about 2 million links. Generated codes can also meet an alias.
- **Fix:** each server leases a block of 1,000 numbers with one atomic
  increment, so generated codes never meet each other. The unique constraint
  catches an alias, and the service tries the next number. A creator who asked
  for an alias gets the 409 instead.
- **Cost:** a server that crashes loses the rest of its block. The numbers have
  gaps, which nobody sees.

A Postgres sequence can be the allocator. Its values are distinct but
[not gapless](https://www.postgresql.org/docs/current/sql-createsequence.html),
which is all we need.

> **Met:** blocks that cannot overlap, and a retry when the constraint refuses
> a code.

## Deep dive: keep a viral link in each server

A celebrity posts a link. It gets 50,000 opens a second for an hour.

```mermaid
flowchart LR
  V[50,000 opens/s] --> LB[Load balancer]
  LB --> U1[URL service + local cache]
  LB --> U2[19 more copies]
  U1 -->|1 read per 5 s| R[(Redis)]
  U2 -->|1 read per 5 s each| R
  R -.->|rare miss| P[(Postgres)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class U1,U2 new
```

- **What breaks:** Redis spreads codes over many nodes, but one code lives on
  one node. Adding nodes does not help it.
- **Fix:** each server keeps the hottest links in its own memory for 5 seconds.
  Twenty servers then ask Redis for this code 4 times a second in total. When
  many requests miss at once, one fetches and the others wait for its answer.
- **Cost:** a link we take down for abuse can still redirect for up to 5
  seconds. Expiry is not affected, because each open checks the time.

At 50,000 opens a second, each server handles 2,500. One server of ours did that
over HTTP with a p99 of 3 ms. Redis saw the 4 reads a second this design
predicts.

> **Met:** a cache in the process, replicas behind it, and a single fetch per
> miss.

## Deep dive: cap the reads when Redis is gone

Redis restarts empty during a busy hour, with 20,000 opens a second across many
codes.

- **What breaks:** opens that Redis absorbed all reach Postgres. It slows down,
  requests pile up, and creates fail with it.
- **Fix:** Redis calls time out after 5 ms. Each server may run only 4 Postgres
  reads at once. Local caches keep answering the hottest links. Requests over
  the cap get `503` with `Retry-After`.
- **Cost:** some visitors see an error while the cache fills.

Count the cap across all servers. Postgres accepts 100 connections by default.
Twenty servers with 4 reads each use 80 of them. Our first draft said 10 each,
which is 200, and Postgres refused the extra ones.

The cap decides who pays. We emptied Redis under 20,000 opens a second:

| Postgres | With the cap | Without it |
| --- | --- | --- |
| Healthy | about 1% refused, p99 of 30 ms | none refused, p99 of 60 ms |
| Slow | 21% refused, p99 of 90 ms | none refused, p99 of 24 seconds or more |

The figures are from runs where the test machine was quiet. A healthy Postgres
hardly needs the cap. A slow one does, because few visitors wait 24 seconds for
a redirect.

Keep the timeout short when Redis hangs instead of failing. An open that misses
calls Redis twice, to read and then to write, so it pays the timeout twice.

If Postgres fails, cached links still redirect until their time to live ends.
Creates fail with 503. A replica that takes over shortens that window.

## Deep dive: let a new link replace "not found"

A poster has a typo, so thousands of people open a code that does not exist.
Each open misses the cache and reaches Postgres. The usual fix is to cache "not
found". It creates a new bug:

```mermaid
sequenceDiagram
  participant V as Visitor
  participant S as URL service
  participant R as Redis
  participant P as Postgres
  V->>S: GET /sale
  S->>P: read sale
  P-->>S: no such link
  Note over S,P: a creator now inserts sale
  S->>R: store "sale: not found"
  V->>S: GET /sale
  S-->>V: 404 for a link that exists
```

- **What breaks:** the "not found" was true when it was read and false when it
  was stored. A replica that is behind the primary has the same effect.
- **Fix:** after the insert, the creating server writes the link into Redis and
  replaces any "not found". A "not found" is written only if the key is empty
  (`SET … NX EX 5`), so it never replaces a link. It lives 5 seconds. It is not
  kept in local caches.
- **Cost:** one extra Redis write per create. If that write fails, a new link
  can answer 404 for up to 5 seconds.

Sharing one lookup has the same gap. A visitor can join a lookup that began
before the link was stored, and receive its "not found". When a joined lookup
finds nothing, the server looks once more.

This does not stop a bot that invents a new code for every request. Nobody asks
for those codes twice, so a cached answer is never used. In our test, 20,000
opens of one unknown code cost 23 Postgres reads, and 20,000 different codes
cost 20,000. Limit how many opens one client may make, as in the
[rate limiter](rate-limiter.md). The cap on Postgres reads bounds the rest.

> **Met:** repeated misses are absorbed without a trip to the database.

## Deep dive: split the links by code

The service grows to 10 billion links. That is 5 TB, and one Postgres primary
becomes slow to back up, to restore and to repair.

```mermaid
flowchart LR
  U[URL service] --> H[Hash the code: bucket 0 to 255]
  H --> M[Map: bucket to primary]
  M --> P1[(Primary 1: 64 buckets)]
  M --> P2[(Primaries 2 to 4: 64 buckets each)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class H,M new
```

- **What breaks:** the size, not the traffic. Ten times the writes is still only
  120 a second.
- **Fix:** put each link on a primary that its code decides. Every open and every
  create already has the code, so each one needs a single primary. An alias is a
  code too, so one database still decides who gets it.
- **Do not use "hash modulo the number of servers".** Going from four primaries to
  five would move 80% of the links. Hash into 256 fixed buckets instead, about
  20 GB each, and keep a small map that says where each bucket lives. A fifth
  primary then takes 51 buckets, a fifth of the data, and the rest stay.
- **Move one bucket at a time.** Copy it, and apply the changes made during the
  copy. Stop its writes for a moment, switch the map, and allow them again. Give
  the map a version. A primary that no longer owns a bucket refuses requests for
  it, so a server with an old map knows that it must load the new one.
- **Cost:** "show all my links" no longer has one place to look. It needs a second
  table, split by creator, which a worker fills from the changes. Every primary
  also needs its own replicas and backups.

At 1 billion links, do not do this yet. In an interview, say the size at which you
would split, and choose the key now. These figures are arithmetic. We have not
measured a split.

## Deep dive: answer from every continent

All our servers are in Virginia. A visitor in Singapore waits about a quarter of a
second for the trip alone, before we do anything.

```mermaid
flowchart LR
  V[Visitor, Singapore] --> U[URL service + Redis]
  U -->|read| R[(Postgres copy)]
  U -.->|code not in the copy| P[(Postgres primary, Virginia)]
  C[Creator, Singapore] --> U
  U -->|create| P
  P -->|changes| R
  classDef new fill:#dbeafe,stroke:#2563eb
  class U,R new
```

- **What breaks:** distance. No cache in Virginia can make it shorter.
- **Fix:** run the service, a Redis and a copy of Postgres in each region. Opens are
  answered there. Creates still go to the one primary. There are 12 a second, and a
  creator can wait a quarter of a second.
- **The copy is behind.** A creator in Virginia gets a link and sends it to a friend
  in Singapore, where the copy does not have it yet. "Not in the copy" is therefore
  not "does not exist". Ask the primary before answering 404, with a cap on such
  calls, because a bot that invents codes would cause one for each.
- **The primary's region is lost.** Opens go on from the copies. Creates stop until a
  copy becomes the new primary. A link that had not reached that copy is gone,
  although we answered 201. To keep the promise, answer 201 only when a second
  region has the link too. That adds a trip to each create.
- **Cost:** a full copy of the links in each region, and a tested procedure for
  changing the primary. Two primaries at once would both give out codes.

If creates must also go on when a region is lost, let two regions write. Generated
codes are the easy half: lease each region its own blocks of numbers, and they never
meet. A chosen alias is the hard half. Two people can ask for `sale` in two regions
at the same moment, and only one place can say who was first. Let a hash of the
alias pick that place. Also refuse aliases of exactly seven characters, so an alias
in one region can never equal a generated code in the other.

We did not build this part.

## Deep dive: take down a bad link

Someone shortened the address of a false bank page, and sends it to thousands of
people. Our abuse team blocks it. The link is already in Redis for a day and in the
memory of twenty servers.

```mermaid
flowchart LR
  A[Abuse team] -->|1. block| P[(Postgres: link, blocked)]
  P -->|2. changes| L[Blocked list]
  L -->|3. every 2 s| U[URL service, list in memory]
  V[Visitor] --> U
  U --> D{On the list?}
  D -->|yes| W[Warning page]
  D -->|no| N[302]
  classDef new fill:#dbeafe,stroke:#2563eb
  class L,D,W new
```

- **What breaks:** every copy of the link must change, and we do not know where they
  all are. If one delete is lost, that copy still redirects for up to a day.
- **Fix:** do not look for the copies. Keep a separate list of blocked codes, and
  have every server fetch what is new on it every 2 seconds. Check the list last,
  after the link is found and before the redirect. An old copy of the link then does
  no harm.
- **A server that cannot fetch the list** keeps using the one it has, and raises an
  alarm. It must not start with no list at all: a new server takes traffic only
  after it has loaded one.
- **Keep the row.** If the blocked link were deleted, its alias would be free, and the
  same person could take it again.
- **Cost:** 100,000 blocked codes take about 10 MB in each server. The promise is
  "blocked within seconds where our servers are healthy". It is not "at once,
  everywhere". A person who already opened the false page is still on it.

This works only because we answer `302`. A browser that had stored a `301` would go
to the false page without asking us. We did not build this part.

## Other designs that work

- **Random codes.** Generate a random code, insert it and retry on a conflict.
  There is no allocator to run. With 1 billion links in 3.5 trillion codes,
  about 1 insert in 3,500 retries. Pick it when simplicity matters more than
  the rare second insert.
- **A hash of the URL.** The same URL gets the same code. Pick it when that is
  the requirement. Here it would force two creators to share one expiry.
- **A key-value store.** Every read is by code, so a store such as DynamoDB fits
  well, and it splits the data by key for you. Postgres is enough here: 500 GB
  and 12 writes a second.
- **301 redirects.** Fewer requests reach us. Pick them when links never expire
  and nobody will ask for click counts.

## Say it in a minute

"Creates are rare, about 12 a second, and opens are 100 times that, so I
optimise the open. One Postgres table holds every link, and a unique constraint
on the code decides who owns it. Each server leases blocks of 1,000 numbers and
encodes them, so creates need no shared lock. An open checks local memory, then
Redis, then Postgres, and always compares the expiry before it answers 302. An
expired link stays cached, so Redis also answers the 410. A viral link stays in
each server's memory, so 50,000 opens a second become a few Redis reads. If
Redis is lost, I cap the reads that reach Postgres and refuse the rest, because
with a slow database everyone would wait."

## How this lesson was made

Grind, by Lycana, marked our first answer, and the **Met** and **Missed** notes
come from there. Then we built the design and measured it.
The numbers changed several parts of the lesson. The code and the results are in
the [URL shortener experiment](../../../../experiments/url-shortener/).
