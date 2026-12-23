---
title: Sharding
family: storage
lesson: split-database
summary: Split the data over several databases when one cannot hold it or write it. The key you split by decides which queries stay cheap.
---

# Sharding

A shop keeps all its orders in one database. When there are too many reads, it adds replicas,
and each replica answers a part of them. Writes are different: every replica has to repeat
every write, and hold all the data. So when the writes or the size are too much, copies do not
help. Split the rows: customers 1 to 1,000 here, the others there. Each such database is a
shard. It holds a part of the data and takes a part of the writes.

## Try these first

Sharding takes away joins, transactions and unique checks across the whole data.
Four cheaper steps often remove the need:

1. Fix the slow queries and add the missing index.
2. Cache the reads, or send them to replicas.
3. Move old or bulky data elsewhere, such as files to object storage.
4. Buy a larger machine.

## When one machine is too small

Do the sum for the writes and for the data. Two rough limits to start from, which you should measure for your own rows:

- **Size:** at a few terabytes, a backup, a restore or a new index takes hours. Suppose you
  allow 2 TB for each database. 8 TB of orders then needs 4.
- **Writes:** one Postgres on a good disk commits some thousands to some tens of thousands
  of small writes a second. 100 orders a second are far below that. 100,000 are above it.

Plan for growth, because adding a shard later is work. If those 8 TB double in two
years, start with 8 shards.

## Choose the key

A query that names the key asks one shard. A query that does not asks all of
them. So write down the queries you run most, and take the key they share.

Take orders as the example:

- **Order id.** New orders are spread evenly, but "my orders" asks every shard. The most common page is
  the slowest.
- **Date.** All new orders go to the newest shard, so one shard takes all the writes.
- **Customer id.** New orders are spread, and "my orders" asks one shard. This is the best of the three.
  One huge customer can still be a problem.

A query by order id still has to find its shard. Put a short hash of the customer in the
order id, or keep a small table that maps one to the other.

> **A good place to stop the first time.** You can say when to split and by which key. The next parts are
> about where each key lives, what you lose, and how to move data.

## Place the keys

Every server must work out which shard has a key. The obvious way is to hash the key, divide
by 8, and take the remainder. That spreads the keys evenly, until you add a ninth shard and
divide by 9:

| Hash | Remainder by 8 | Remainder by 9 |
| --- | --- | --- |
| 40 | 0 | 4 |
| 41 | 1 | 5 |
| 42 | 2 | 6 |

Nearly every remainder changes, so about 8 of every 9 rows must move.

**Fix:** cut the data into many more parts than you have shards, and move whole parts:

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

## The shard that gets too much

An even split of keys is not an even split of work. One customer can be larger than all others on a
shard. Try these in order:

1. **Many reads of one key?** Use a cache.
2. **A huge customer?** Give them a shard of their own. The table of parts makes it easy.
3. **Too large for one shard?** Split that customer's rows further, such as by project. A query that names
   no project then asks several shards.

## What you give up

- **A transaction over two shards.** Keep rows that change together on one
  shard, by the same key. For the rest, write one side and let a queue do the
  other.
- **A unique email over all shards.** Keep a separate table, sharded by the
  email.
- **Totals over everybody.** Send a copy of the data to a system made for
  reports.

## Move a part while people write

Copy the part to its new shard while the old one still takes the writes, and send every later change
after it. When the copy has caught up, stop the writes to this one part for a moment, let the last
changes arrive, and change the table. A server that still has the old table asks the old shard, which
refuses. The server then reads the table again.

In [our build](../../../../experiments/split-database/) this paused one part for 3 to 6 ms, and the rest
of the data noticed nothing. The [lesson](../lessons/split-database.md) goes through each step.

## A name you will hear: consistent hashing

You can skip this and lose only the name. It has the same effect as the table of parts, without a
table. Picture the hashes as numbers
on a clock face. Each shard sits at some places on it, and a key belongs to the next shard
clockwise:

```mermaid
flowchart LR
  K1[Key at 1] --> A[Shard A at 3]
  K2[Key at 4] --> B[Shard B at 7]
  K3[Key at 8] --> C[Shard C at 11]
```

Put a new shard at 9. Only the keys between 7 and 9 move to it, and the others stay. Real
systems give each shard many places, so that the parts come out even.

## In the interview

Say why one machine is not enough, then name the key and the query that becomes
expensive. "I shard by customer, because 9 of 10 queries ask for one customer.
The daily report asks every shard, so it runs on a copy."
