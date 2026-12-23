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
  copy of its URL stays right until we take the link down.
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

## How much load is that?

Turn the daily figures into load:

- **Opens:** 100 million ÷ 86,400 seconds is about 1,160 a second on average. We
  assume that a busy hour reaches 20,000.
- **Creates:** one for every 100 opens, so about 12 a second.
- **Disk:** 1 billion links of 500 bytes are 500 GB, before indexes and replicas.

One database can hold that and write it. The hard number is the 50,000 opens a
second on one code, our assumption for a viral link. A deep dive below is about it.

## Core entities

The things the service stores. `PK` marks the primary key, which finds one row.

```mermaid
erDiagram
  CREATOR ||--o{ LINK : creates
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

## Design: start with one server and one table

```mermaid
flowchart LR
  C[Creator] -->|POST /urls| U[URL service]
  V[Visitor] -->|GET /code| U
  U -->|insert, read by code| P[(Postgres: links)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class U,P new
```

Begin with the service you would build at work.

- **Create:** check the URL, make a code, insert the row, then answer 201. The row
  is saved before the creator sees the link, because a poster may be printed a
  minute later.
- **Open:** read the row by its primary key, then answer with a redirect.

This works, and an average day fits on it. Two choices are left: the code, and the redirect. The next
sections then add a part only when something fails without it.

## Design: where does the code come from?

Count the links, and write the number with the 62
letters and digits instead of the 10 digits. That is called base62: 125 becomes
`21`. Seven characters are enough for 62^7, about 3.5 trillion codes, or 3,500
for each link we store.

A plain count has a flaw. Whoever gets `21` can type `22` and see the next
person's link. So we shuffle the number first, with a fixed rule that never turns
two numbers into the same one. The codes stay unique and stop running in order.

## Design: which redirect?

The answer to an open is a `302`, "go there this time". The other choice is a
`301`, "go there from now on". A browser may remember a `301`, because
[RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.4.2) allows it by
default. It would then skip us on the next click, and miss the day when the link
ends. The cost of a `302` is one request to us for every click.

## Design: give each server its own numbers

**What is missing:** one server can stop, and it cannot take 50,000 opens a second.
So we run twenty behind a load balancer. Together with the busy hour, that is 70,000 opens a second, or 3,500 for each. A few of
them can be missing. Now all of them make codes, and two must never count to the same number.

They could share one counter in the database. That is correct, and each create then
makes one more call before its insert. Instead, a server takes 1,000 numbers in one
call and uses them up by itself. The first server gets 1 to 1,000, the second 1,001
to 2,000. This is called leasing a block.

```mermaid
flowchart LR
  C[Creator] --> LB[Load balancer] --> U[URL service, ×20]
  U -->|lease 1,000 numbers| A[(Id allocator)]
  U -->|insert link| P[(Postgres: links)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class LB,A new
```

The counter that gives out blocks is the id allocator. A Postgres sequence can do
it. A server that crashes loses the rest of its block. That leaves gaps, which
nobody sees.

At 12 creates a second, the shared counter would also keep up. Random codes work
too, as the section on other designs shows. We take blocks because a create then
needs nothing but its insert. See [unique ids at scale](../concepts/unique-ids.md).

## Design: ask Redis first, then Postgres

**What is missing:** in a busy hour, all 20,000 opens a second read Postgres, and many
of them ask for the same popular links. A link never changes, so a copy of it stays
right. We keep copies in Redis.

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
[caching reads](../concepts/read-through-caching.md).

Expect about three opens in four to find their link in Redis. That leaves about 5,000 reads a second for
Postgres in a busy hour, and 290 on average. They are for links that few people
open: a link opened once a week has left a one-day cache before its next open. The rate comes from a
model in which a few links get most of the opens, and a small load test agreed with it.

## Design: let the creator choose the code

**What is missing:** a creator wants `sho.rt/sale`. A code that a person chose is called an alias.

**What breaks:** looking first and inserting second leaves a gap, and two creators can both see that
the alias is free.

**Fix:** insert at once. The code is the primary key, so Postgres refuses the second row, and the service
answers 409.

## Design: links that end

**What is missing:** a creator can also choose a day when the link stops.

```mermaid
flowchart LR
  V[Visitor] --> LB[Load balancer] --> U[URL service, ×20]
  U -->|link and end date| R[(Redis)]
  U -.->|on a miss| P[(Postgres: links)]
  U --> E[Check the end date: 302 or 410]
  classDef new fill:#dbeafe,stroke:#2563eb
  class E new
```

**Fix:** store the end date in Redis with the link. Every open compares it with the clock, wherever the
link was found.

> **Common mistake:** letting the Redis entry end together with the link. People keep opening a
> campaign's links after it ends, and each open would then read Postgres to learn that the link is over.
> In our test, 2,000 such opens a second sent 1,340 reads a second to Postgres. With the entry kept for
> its normal day, there were none.

> **A good place to stop the first time.** The design now does everything the
> requirements ask on a normal day. Close the page and say it aloud. Then try the first
> questions of the [drill](../quizzes/url-shortener.md), which are about this part. The deep dives below are for the bad
> days, and each one stands alone.

## Deep dive: a new code meets an alias

Blocks keep the servers' codes apart. An alias comes from a person, so it can be any
code. A creator takes the alias `SprSale` today, and next week a server's number
turns into `SprSale` too.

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

- **What breaks:** one code would lead to two pages.
- **Fix:** both kinds of code share one column, and its primary key accepts a code
  once. When a generated code is refused, the service inserts again with its next
  number. A creator who asked for an alias gets the 409 instead.
- **Cost:** now and then, a create needs a second insert.

The same rule protects you from a colleague who replaces the blocks with random
codes. Random codes meet each other sooner than you expect: every new one can match
any older one, so a first match is likely after about 2 million links. The primary
key refuses it.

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

- **What breaks:** a busy Redis runs on several machines, called nodes, and each code
  lives on one of them. More nodes help when there are many links. This is one link,
  so one node gets all 50,000 opens. We assume that a node answers at most about 100,000 simple
  reads a second. This link takes half of that and slows every link beside it.
- **Fix:** each server keeps the hottest links in its own memory for 5 seconds.
  Twenty servers then ask Redis for this code 4 times a second in total.
- **Cost:** a link now lives in more places. If we take one down, these copies still answer for a moment.
  [Go further](../further/url-shortener.md) shows how to stop them.

**What breaks next:** when the 5 seconds end, many opens on a server find the entry gone in the same
moment, and all of them ask Redis. **Fix:** the first one asks, and the others wait for its answer.

Of these 50,000 opens a second, each server handles 2,500. One server of ours did that
over HTTP with a p99 of 3 ms. Redis saw the 4 reads a second this design
predicts.

## Deep dive: cap the reads when Redis is gone

Redis restarts empty during a busy hour, with 20,000 opens a second across many
codes.

- **What breaks:** opens that Redis absorbed all reach Postgres. It slows down,
  requests pile up, and creates fail with it.
- **Fix:** give each server a few connections to Postgres, and refuse the opens that
  find none free. They get `503` with `Retry-After`. The hottest links still come from
  each server's memory.
- **Cost:** some visitors see an error while the cache fills.

How many connections? Postgres accepts 100 by default. Divided by twenty servers that
is 5 each. Take 4. That uses 80, and leaves 20 for the
creates, for the service that hands out codes and for a person who has to look inside.

> **Common mistake:** choosing a number for one server and forgetting to multiply.
> Ten connections on each of twenty servers is 200, and Postgres refuses the extra
> ones.

## Deep dive: refuse, or let them wait?

Must the extra opens be refused? They could also stand in line inside the server until
a connection is free. We tried both. Each server had 4 connections in both cases, and
we emptied Redis under 20,000 opens a second:

| With a slow Postgres | Extra opens are refused | Extra opens stand in line |
| -------------------- | ----------------------- | ------------------------- |
| Refused              | 21%                     | none                      |
| p99                  | 90 ms                   | 24 seconds or more        |

So refuse: few visitors wait 24 seconds for a redirect. With a healthy Postgres it hardly matters. The
p99 was 30 ms with refusals, about 1% of the opens, and 60 ms with the line.

## Deep dive: Redis takes calls and never answers

This is worse than a Redis that is gone, because no error comes back.

- **What breaks:** each open waits for an answer that never comes.
- **Fix:** give up on a Redis call after 5 ms, and read Postgres.
- **Cost:** an open that misses calls Redis twice, to read and then to write, so it pays the wait twice.
  With a limit of 50 ms, our slowest opens took over 100 ms, which breaks our target.

**And if Postgres fails?** Links in Redis still redirect until their day is over, and creates answer
503. A copy of the database that takes over makes this short.

## Deep dive: let a new link replace "not found"

A poster has a typo, so thousands of people open a code that does not exist.
Each open misses the cache and reaches Postgres. The usual fix is to keep "not found" in Redis too, for 5
seconds. Then only the first open reads Postgres.

That fix brings a new bug, when somebody creates the link in just that moment:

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
  was stored.
- **Fix:** after the insert, the creating server writes the link into Redis and
  replaces any "not found". A "not found" is stored only if Redis has nothing for that code, so it
  never replaces a link. It lives 5 seconds. In Redis this is one command: `SET sale "not found" NX EX 5`.
  `NX` means "only if empty", and `EX 5` means "for 5 seconds".
- **Cost:** one extra Redis write per create. If that write fails, a new link
  can answer 404 for up to 5 seconds.

This helps with one wrong code that many people open. A bot that invents a new code
each time is another problem, and [more on the URL shortener](../further/url-shortener.md)
treats it.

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
encodes them, so a create needs only its insert. An open checks local memory, then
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
databases, answers from every continent, takes down a bad link, and stops a bot that
invents codes.
