---
title: Caching reads and hot keys
family: reads
summary:
  How a cache in front of the database serves most reads, stays fresh, and
  survives one key that everyone wants.
---

# Caching reads and hot keys

A URL shortener gets 100 million opens a day. That is about 1,160 a second, and 20,000 in the busiest
hour. Each open looks up one code. The database should not see most of them.

## Ask the cache first

On a miss, the service reads the database and writes the answer into the cache, with a time after which
it ends. That time is called the TTL.

```mermaid
sequenceDiagram
  participant S as URL service
  participant R as Redis
  participant P as Postgres
  S->>R: GET code abc123
  R-->>S: miss
  S->>P: SELECT url WHERE code = 'abc123'
  P-->>S: https://example.com/long
  S->>R: SET abc123 url EX 86400
```

## How long to keep an entry

A few links get most of the opens, so even a short time helps. The share of reads that find their entry is
the hit rate. Here it is for 1 billion links, from a model:

| Entry lives | Hit rate | Entries in the cache |
| ----------- | -------- | -------------------- |
| 1 hour      | 60%      | 1.7 million          |
| 1 day       | 75%      | 25 million           |
| 30 days     | 90%      | 295 million          |

A day is a good start. The last 15 points cost twelve times the memory.

## Keep it fresh

A link never changes, but most data does. Take a profile page whose owner edits their name. Two habits
are enough for most systems:

- **Give every entry a TTL.** An old value then lives for one TTL at most, whatever
  else goes wrong.
- **Delete the copy after a write.** The next read misses and stores the new value.

## When one key is hot

A link shared by a celebrity can draw 50,000 opens a second. Redis spreads keys
over several machines, but one key lives on one of them. More machines do not help.

**Fix:** keep the hottest codes in each server's own memory for a few seconds. With 20 servers
and 5 seconds, Redis sees 4 reads a second for that code. See
[a copy in every server](per-node-caches.md).

> **A good place to stop the first time.** Cache, TTL, delete after a write, and a copy in memory for the
> hottest keys. The rest is about three things that go wrong.

## Everybody misses at once

A busy entry ends. In the same moment thousands of requests miss, and all of them ask the database. This is
called a stampede.

**Fix:** let the first request ask, and let the others wait for its answer.

## The value that does not exist

Many people open one wrong code, and each open misses. Store "not found" too, for a few seconds.

## An old value slips in

A delete leaves a small gap, because a reader can be in the middle of a miss:

```mermaid
sequenceDiagram
  participant V as Reader
  participant R as Cache
  participant P as Postgres
  participant O as Owner
  V->>R: get name
  R-->>V: miss
  V->>P: read name
  P-->>V: Ana
  O->>P: change to Anna
  O->>R: delete name
  V->>R: store Ana
  Note over R: the old name, for a whole TTL
```

With a TTL of a minute, a profile page can live with that. Where it cannot, store a version number
with the copy, and let the cache refuse a lower one.
[More on nearby places](../further/nearby-places.md) shows the steps.

## In the interview

Say the hit rate you expect, the TTL behind it, and what reaches the database.
"I keep each link for a day, so I expect 75% of reads to hit the cache. Of 20,000 reads a second in the
busiest hour, Postgres gets 5,000, and one database can answer that."
