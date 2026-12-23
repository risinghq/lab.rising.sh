---
title: URL shortener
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

## Functional requirements

What people can do:

- A creator turns a long URL into a short one.
- A visitor opens a short URL and lands on the original.
- A creator can choose the code themselves, and a date when the link stops.

## Non-functional requirements

How well it must work:

- 99 of 100 redirects take under 100 ms, measured at our servers. That time is
  called the p99.
- Every code leads to exactly one link.
- A link works as soon as its creator receives it, and is not lost afterwards.
- One link can draw 50,000 opens a second without slowing the others.
- Redirects keep working when Redis fails, and popular ones when Postgres
  fails.

Arithmetic: 100 million opens over 86,400 seconds is about 1,160 a second on
average. One create per 100 opens is 12 creates a second. At 500 bytes a link,
1 billion links is 500 GB before indexes and replicas. The averages are small.
The hard number is the 50,000 opens a second on one code, which is our own
assumption for a viral link, and it shapes more of the design than the averages
do.

## Core entities

The things the service stores. `PK` marks the primary key, which finds one row.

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
codes, so one unique constraint covers both. A separate table of aliases would
need its own check against the generated codes, and two checks can disagree.

## API

The requests the service accepts. A `POST` makes something and a `GET` reads it.

- `POST /urls` with `{url, alias?, expiresAt?}` returns
  `201 {code, shortUrl, expiresAt}`. A `?` marks what may be left out. The creator
  comes from the session.
- It returns `400` for a bad URL, alias or date, and `409` when the alias is
  taken.
- `GET /{code}` sends the browser on to the long URL with a `302`. It answers `404` for an
  unknown code and `410` for an expired one.
- These numbers are status codes. The 200s mean it worked, the 300s send the browser
  on, the 400s say what is wrong with the request, and the 500s say that we failed.

Two checks belong at creation. Accept only `http` and `https` URLs, so nobody
shortens a `javascript:` link. Refuse aliases that match the site's own paths,
such as `urls` or `login`.

## Design: make codes from leased numbers

```mermaid
flowchart LR
  C[Creator] --> LB[Load balancer] --> U[URL service, ×20]
  U -->|lease 1,000 numbers| A[(Id allocator)]
  U -->|insert link| P[(Postgres: links)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class U,A,P new
```

Twenty servers make links at once, and two of them must never make the same code.
So the id allocator, a counter that all of them share, gives each server its own
block of 1,000 numbers. A server then makes codes without asking anybody.

1. The service checks the URL and the expiry date.
2. It takes the next number from its block.
3. It turns that number into another one, by a secret rule. Two different numbers
   never give the same result, so the codes stay unique, and they no longer run in
   order. It writes the result in base62, which makes it short.
4. It inserts the link, then answers 201.

Seven base62 characters give 62^7, about 3.5 trillion codes. That is 3,500
times the links we store. See [unique ids at scale](../concepts/unique-ids.md).

The allocator is the only source of numbers. A second one, such as a database
sequence next to it, could hand out a number the first already gave.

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
second for Postgres. It is not higher because opens spread over many links that
few people share, and a link opened once a week has left a one-day cache before
its next open. A 30-day entry reaches 90% and needs about twelve times the
memory.
These rates come from a model of popularity: the second link gets half the opens of
the first, the third gets a third of them, and so on. A small load test agreed with
the model.

The answer is a `302`, "go there this time". The other choice is a `301`, "go there from
now on". Browsers may store a `301` without being told to, because [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.4.2)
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

The diagram has one expiry check, and both paths pass through it. Two checks,
one on each path, are two places where a later change can forget the rule.

> **First time here? You can stop at this point.** The design now does everything the
> requirements ask on a normal day. Close the page and say it aloud. The deep dives below
> are for the bad days. Read them another day, and take the drill after them, because it
> asks about both.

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
  one node. Adding nodes does not help it. We plan for about 100,000 simple reads
  a second on a node, so this link takes half of it and slows its neighbours.
- **Fix:** each server keeps the hottest links in its own memory for 5 seconds.
  Twenty servers then ask Redis for this code 4 times a second in total. When
  many requests miss at once, one fetches and the others wait for its answer.
- **Cost:** a link that we take down, such as one to a fake bank, can still open
  for up to 5 seconds. Expiry is not affected, because each open checks the time.

At 50,000 opens a second, each server handles 2,500. One server of ours did that
over HTTP with a p99 of 3 ms. Redis saw the 4 reads a second this design
predicts.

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
Twenty servers with 4 reads each use 80 of them.

> **Common mistake:** choosing a cap for one server and forgetting to multiply.
> Ten reads on each of twenty servers is 200 connections, and Postgres refuses
> the extra ones.

The cap decides who gets an error and who waits. We emptied Redis under 20,000
opens a second:

| Postgres | With the cap                   | Without it                              |
| -------- | ------------------------------ | --------------------------------------- |
| Healthy  | about 1% refused, p99 of 30 ms | none refused, p99 of 60 ms              |
| Slow     | 21% refused, p99 of 90 ms      | none refused, p99 of 24 seconds or more |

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

## Built and measured

We built this design and measured it. The code, the results and the guesses the
numbers proved wrong are in the
[URL shortener experiment](../../../../experiments/url-shortener/).

## Go further

[More on the URL shortener](../further/url-shortener.md) splits the links over several
databases, answers from every continent, and takes down a bad link.
