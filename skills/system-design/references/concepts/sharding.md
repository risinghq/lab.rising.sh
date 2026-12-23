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

Shard when the arithmetic says that one machine is too small for the writes or the data.
Two rough limits to start from, which you should measure for your own rows:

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

| Key | "My orders" | New orders | Problem |
| --- | --- | --- | --- |
| Order id | asks every shard | spread evenly | the most common page is the slowest |
| Date | asks many shards | all on the newest shard | one shard takes all writes |
| Customer id | asks one shard | spread evenly | one huge customer |

For a shop, the customer id is the best of the three.

A query by order id still has to find its shard. Put the shard number in the
order id, or keep a small table that maps one to the other.

## Place the keys

Every server must work out which shard has a key. The obvious way is to hash the key, divide
by 8, and take the remainder. That spreads the keys evenly, until you add a ninth shard and
divide by 9:

| Hash | Remainder by 8 | Remainder by 9 |
| --- | --- | --- |
| 40 | 0 | 4 |
| 41 | 1 | 5 |
| 42 | 2 | 6 |

Nearly every remainder changes, so about 8 of every 9 rows must move, or 89%. In
[our build](../../../../experiments/split-database/) it was 87.5% of the rows, because the
customers were not all the same size.

Instead, cut the data into many more parts than you have shards, and move whole parts:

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

## Move a part while people write

1. Copy the part to its new shard, and keep sending it the changes made after the copy
   began. Postgres can do this; it is called logical replication.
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

## A name you will hear: consistent hashing

It has the same effect as the table of parts, without a table. Picture the hashes as numbers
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
