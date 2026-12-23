---
title: Caching reads and hot keys
family: reads
summary:
  How a cache in front of the database serves most reads, stays fresh, and
  survives one key that everyone wants.
---

# Caching reads and hot keys

A shortener serves 100 million opens a day, about 1,200 a second, with peaks
several times higher. Each open looks up one code. The database should not see
most of them.

## The read path

The service asks the cache first. On a miss, it reads the database and writes
the answer into the cache with a time to live (TTL). This is called cache-aside.
Some caches load the row from the database themselves, which is called read-through.
The reader sees no difference.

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

A link never changes, so its copy is never wrong. Most data does change. Take a
profile page whose owner edits their name. Two habits are enough for most systems:

- **Give every entry a TTL.** An old value then lives for one TTL at most, whatever
  else goes wrong.
- **Delete the copy after a write.** The next read misses and stores the new value.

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

With a TTL of a minute, a profile page can live with that. Where it cannot, number the
versions of the row, store the number with the copy, and let the cache refuse a lower one.
[More on nearby places](../further/nearby-places.md) shows the steps.

Two cases need a rule of their own:

- **A value that does not exist.** Many people open one wrong code, and each open misses.
  Store "not found" too, for a few seconds.
- **A value that ends at a known time,** such as a link with an end date. Store that time
  in the entry and compare it on every read. Keep the normal TTL. If the entry itself ended
  at that time, every later open would go to the database to learn that it is over.

## When one key is hot

A link shared by a celebrity can draw 50,000 opens a second. Redis spreads keys
across nodes, but one key lives on one node, so more nodes do not help. Measure
what one node can answer before you design for this.

```mermaid
flowchart LR
  U[Users] --> LB[Load balancer]
  LB --> S[URL service, ×20:<br/>its own memory first]
  S -- not in memory --> R[(Redis)]
  S -. not in Redis .-> P[(Postgres)]
```

1. **Keep the hottest codes in each server's memory** for a few seconds. With 20 servers
   and 5 seconds, Redis sees 4 reads a second for that code instead of 50,000. See
   [per-node caches](per-node-caches.md).
2. **Let one fetch, and the others wait.** When a hot entry ends, thousands of requests
   miss in the same moment, and all of them ask the database. This is called a stampede.
   Let the first one ask, and give its answer to the rest.
3. **If you cannot keep copies in memory,** give that Redis node replicas, which are
   copies of the node, and spread the reads over them. A replica can be a moment behind.

## In the interview

Say the hit rate you expect, the TTL behind it, and what reaches the database.
"I keep each link for a day, so I expect 75% of reads to hit the cache. Of 1,200
reads a second, Postgres gets 300, and one primary handles that easily."
