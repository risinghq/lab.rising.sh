---
title: Read-through caching and hot keys
family: reads
summary:
  How a cache in front of the database serves most reads, stays fresh, and
  survives one key that everyone wants.
---

# Read-through caching and hot keys

A shortener serves 100 million opens a day, about 1,200 a second, with peaks
several times higher. Each open looks up one code. The database should not see
most of them.

## The read path

The service asks the cache first. On a miss, it reads the database and writes
the answer into the cache with a time to live (TTL). Its exact name is
cache-aside, because the service does the loading. In a strict read-through
cache, the cache itself loads the row, and the reader sees the same result.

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

A few links get most of the traffic, but the rest adds up. The hit rate depends
on how long an entry lives. This model has 1 billion links. The second link gets
half the opens of the first, the third gets a third of them, and so on:

| Entry lives | Hit rate | Database reads a second | Entries in the cache |
| ----------- | -------- | ----------------------- | -------------------- |
| 1 hour      | 60%      | 464                     | 1.7 million          |
| 1 day       | 75%      | 292                     | 25 million           |
| 30 days     | 90%      | 114                     | 295 million          |

## Keeping it fresh

- **TTL.** Every entry expires, so a stale value lives at most one TTL.
- **Delete on write.** When an owner edits or deletes a link, the service
  deletes the cached copy. The next read refills it. Deleting is safer than
  writing the new value with no check, because two racing writers could leave
  the older value behind.
- **Compare versions.** A delete has its own race. A reader misses and reads the
  old row, the owner edits and deletes, and then the reader stores the old value
  for a whole TTL. Where that matters, store the row's version with the copy and
  let the cache refuse an older one. Then the owner's edit can write the new
  value. [More on nearby places](../further/nearby-places.md) shows the steps.
- **Negative caching.** Cache "not found" for a short TTL, so many people
  opening one wrong code cost a few database reads. It does not stop a bot that
  asks for a new random code each time, because no answer is used twice. A
  [rate limit](token-bucket.md) on each client does.
- **A known end.** When a value changes at a time you already know, such as a
  link's expiry, store that time in the entry and compare it on every read. Keep
  the normal TTL. An entry that ends at the expiry sends every later open to the
  database.

## When one key is hot

A link shared by a celebrity can draw 50,000 opens a second. Redis spreads keys
across nodes, but one key lives on one node, so more nodes do not help. Measure
what one node can answer before you design for this.

```mermaid
flowchart LR
  U[Users] --> LB[Load balancer]
  LB --> S1[URL service + local cache]
  LB --> S2[URL service + local cache]
  S1 -- miss --> R[(Redis primary and replicas)]
  S2 -- miss --> R
  R -- miss --> P[(Postgres)]
```

Fixes, in order of reach:

1. **A small in-process cache** on each service copy, holding the hottest codes
   for a few seconds. With 20 copies and 5-second entries, Redis sees 4 reads a
   second for that code instead of 50,000. This is the same move as
   [per-node caches](per-node-caches.md).
2. **Redis replicas** for reads, so other keys on that node keep their speed.
3. **Request coalescing.** When many requests miss the same key at once, one
   fetches it and the rest wait for that answer. That stops a stampede on the
   database the moment a hot entry expires. It is also called a thundering herd.
   A request that joined and got "not found" should look once more: the value
   may have been written after that fetch began.

## In the interview

Say the hit rate you expect, the TTL behind it, and what reaches the database.
"I keep each link for a day, so I expect 75% of reads to hit the cache. Of 1,200
reads a second, Postgres gets 300, and one primary handles that easily."
