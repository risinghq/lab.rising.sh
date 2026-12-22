---
title: Sharding
family: storage
summary: Split the data over several databases when one cannot hold it or write it. The key you split by decides which queries stay cheap.
---

# Sharding

One database has a limit on what it can store and on what it can write. Replicas
add reads, and every replica still repeats every write. When the writes or the
size are the limit, split the rows. Each shard then holds a part of the data and
takes a part of the writes.

## Try these first

Sharding takes away joins, transactions and unique checks across the whole data.
Four cheaper steps often remove the need:

1. Fix the slow queries and add the missing index.
2. Cache the reads, or send them to replicas.
3. Move old or bulky data elsewhere, such as files to object storage.
4. Buy a larger machine.

Shard when the arithmetic says that the largest machine is too small for the
writes or the data.

## Choose the key

A query that names the key asks one shard. A query that does not asks all of
them. So write down the queries you run most, and take the key they share.

Take orders as the example:

| Key | "My orders" | New orders | Problem |
| --- | --- | --- | --- |
| Order id | asks every shard | spread evenly | the most common page is the slowest |
| Date | asks many shards | all on the newest shard | one shard takes all writes |
| Customer id | asks one shard | spread evenly | one huge customer |

For a shop, the customer id is the best of the three.

A query by order id still has to find its shard. Put the shard number in the
order id, or keep a small table that maps one to the other.

## Place the keys

With `hash(key) % 8`, going from 8 shards to 9 moves about 8 of every 9 rows,
87.5% of them in [our build](../../../../experiments/split-database/). Cut the data into many more parts than you have shards, and move whole parts:

```mermaid
flowchart TD
  K[Customer id] -->|hash| P[One of 1,024 parts]
  P -->|small table| S1[Shard 1]
  P --> S2[Shard 2]
  P --> S8[Shard 8]
```

The part of a key never changes. A ninth shard takes over 113 of the 1,024
parts, and the other 911 stay where they are. The table is small, so every
server keeps a copy.

Consistent hashing has the same effect without a table. Each shard owns many
points on a ring, and a key belongs to the next point.

## Move a part while people write

1. Copy the part to its new shard, and follow its later changes from the log,
   such as with logical replication.
2. When the copy has caught up, stop writes to this one part.
3. Write a marker row on the old shard. Changes arrive in order, so when the
   marker is on the new shard, every change before it is there too.
4. Change the table and let writes go on.

Change the table first, and reads miss rows until the copy is done. Copy first
and switch, and the writes made during the copy stay behind. In our build the
right order paused one part for 3 to 6 ms, and the rest of the data noticed
nothing.

## The shard that gets too much

An even split of keys is not an even split of work. One customer can be larger
than a whole shard.

- Give a huge customer a shard of their own. The table of parts makes it easy.
- Split that customer's rows further, such as by customer and project, only
  when one shard is too small for them. A query that names no project then asks
  every shard, and every shard does its work.
- When the problem is many reads of one key, use a cache.

## What you give up

- **A transaction over two shards.** Keep rows that change together on one
  shard, by the same key. For the rest, write one side and let a queue do the
  other.
- **A unique email over all shards.** Keep a separate table, sharded by the
  email.
- **Totals over everybody.** Send a copy of the data to a system made for
  reports.

## In the interview

Say why one machine is not enough, then name the key and the query that becomes
expensive. "I shard by customer, because 9 of 10 queries ask for one customer.
The daily report asks every shard, so it runs on a copy."
