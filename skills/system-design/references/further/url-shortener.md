---
title: More on the URL shortener
summary: Ten times the links, visitors on every continent, a bad link that must stop working within seconds, and a bot that invents codes.
---

# More on the URL shortener

The [lesson](../lessons/url-shortener.md) serves 1 billion links from one place. These
parts say what changes when the service grows. Read them when the lesson is clear, or
when an interviewer has time left.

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

## Deep dive: a bot that invents codes

The lesson keeps "not found" in Redis for 5 seconds. That works for a poster with a
typo, where everyone opens the same wrong code. A bot tries a new code each time.

- **What breaks:** nobody asks for an invented code twice, so the stored answer is
  never used. In our test, 20,000 opens of one unknown code cost 23 reads in Postgres,
  and 20,000 different codes cost 20,000.
- **Fix:** limit how many opens one client may make, as in the
  [rate limiter](../lessons/rate-limiter.md). The few connections of each server bound
  what still gets through.
- **Cost:** many people can share one network address, such as an office, so the limit
  must leave room for them.

## Deep dive: a visitor who joins an old lookup

When many opens miss at once, one asks and the others wait for its answer. Suppose
that lookup began just before a link was stored. A visitor who arrives just after the
link was stored joins it, and is told "not found".

- **Fix:** an open that joined a lookup and got nothing looks once more by itself. That
  second look began after the link was stored, so it finds it.
- **Cost:** one more read, and only for codes that were not found.
