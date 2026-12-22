---
title: Split a database
summary: Tasks of 10,000 companies on one, two and four Postgres shards, with a ninth shard added, a part moved while people write, and one company with a third of everything.
source: https://lab.rising.sh/practice/split-database/
started: 2026-12-16
question: split-database
status: done
lesson: "Split by the key that most requests carry, and move whole parts. A ninth shard then moves a ninth of the data, and a move loses nothing if writes pause until the new shard has caught up."
---

## Brief

Our own interview question asks how to split the tasks of 10,000 companies
over several databases. One company holds almost a third of all tasks. The
question, its drill and the concept page made claims about how much a new
shard moves, which order of moving loses data, and what to do with the large
company. Nobody had tried them. This experiment builds the split and measures
each claim.

## Design

- A company's id is hashed to one of 1,024 parts. A table says which shard
  holds each part, and every client keeps a copy.
- A request that names the company asks one shard. A task id that names no
  part asks every shard.
- A new shard takes whole parts from the fullest shards.
- A part moves by logical replication. The old shard publishes the part's rows,
  and the new shard subscribes. When the copy is done, writes to that part
  pause. A marker row is written on the old shard, and when it arrives on the
  new one, the table changes and writes go on.
- The large company can have a shard to itself, or be split by project into 64
  parts of its own.

## Build

`src/` holds the split:

- `parts.ts`: the hash, the 1,024 parts, the table of parts, a new shard and a
  shard of its own.
- `schema.sql`: the tasks, and the table of marker rows.

`bench/` starts the shards and sends the requests:

- `lab.ts`: one Postgres for each shard, each on a core of its own.
- `companies.ts`: companies of many sizes, a few large and a long tail of small
  ones, with or without one giant.
- `clients.ts` and `run-clients.ts`: clients on other cores that send reads,
  writes and lookups by id, at full speed or at a fixed rate.
- `runs/`: one file for each test below.

`bun run measure` starts the shards, runs every test, and writes
`results.json` and the charts. It needs Linux and Postgres 18.

```sh
cd experiments/sharding
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/split-database.md) goes
through the design step by step, with diagrams.

## Measurements

Every test ran twice on a 24-core server (AMD EPYC 7B13). The tables show the
first time. The second agreed within a few percent, except where the text says
so. Each shard is a real Postgres 18 on one core of its own (two hardware
threads). The data is 2 million tasks of 10,000 companies.

| Claim in our first text | Measured |
| --- | --- |
| With `hash % 8` to `hash % 9`, about 8 of every 9 rows move. | **Yes.** 88.5% of the companies and 87.5% of the tasks moved. |
| With 1,024 parts, a ninth shard takes about 113 parts. | **Yes.** 113 parts moved, holding 11.4% of the tasks. |
| A request that asks every shard gets worse as shards are added. | **Yes.** Lookups by an id that names no shard went from 42,102 a second on one shard to 38,003 on four. Lookups that knew their shard went to 150,780. |
| Switching the table first shows short lists. | **Yes.** 2,128 of 4,645 lists missed tasks. |
| Copying first loses the writes made during the copy. | **Yes.** 3,893 of 8,950 writes were gone. |
| Replicating, then pausing the part, loses nothing. | **Yes.** No write lost and no short list. |
| The pause lasts about a second. | **Wrong.** It lasted 3.3 ms, and 6.2 ms the second time. |
| A compare step checks the copy before the switch. | **Not needed.** The marker row proves that every earlier change arrived. |
| A shard of its own protects the others from the large company. | **Yes.** The others' slowest 1% fell from 25 to 43 ms to 3 to 4 ms. |
| Splitting the large company by project costs it and nobody else. | **Wrong.** Its lists asked all four shards, and everyone's slowest 1% rose to 20 to 42 ms. |

### A ninth shard

This test only counts. Each company goes to `hash(company) % 8`, then to
`% 9`. Then the same companies go to the table of parts, and the ninth shard
takes parts from the others.

| Placing | Companies moved | Tasks moved | Fullest shard against the mean |
| --- | --- | --- | --- |
| `hash % 8`, then `% 9` | 8,848 (88.5%) | 87.5% | 1.081 |
| Table of 1,024 parts | 1,165 (11.7%) | 11.4% | 1.067 |

The table moves a ninth and keeps the shards as even as the modulo does.

### Writes divide over the shards

Eight clients wrote new tasks as fast as the shards took them, for 15 seconds.

| Shards | Writes a second | Middle | Slowest 1% |
| --- | --- | --- | --- |
| 1 | 26,706 | 3.02 ms | 33.5 ms |
| 2 | 50,006 | 1.36 ms | 23.2 ms |
| 4 | 87,371 | 0.215 ms | 17.9 ms |

Two shards took 1.9 times as many, and four took 3.3 times as many. No write
failed. Each shard used between 1.4 and 2 hardware threads.

### An id that names no shard

A link holds only the task's id. If the id says which part it is in, the client
asks one shard. If not, it asks every shard and keeps the one answer that is
found.

| Shards | Id names the shard, a second | Id names no shard, a second |
| --- | --- | --- |
| 1 | 41,980 | 42,102 |
| 2 | 81,670 | 42,450 |
| 4 | 150,780 | 38,003 |

![Tasks found by id each second, with one, two and four shards](charts/scatter.svg)

Asking every shard does the work once on each, so more shards add no capacity.
With four, it lost a tenth to the extra round trips.

At a fixed 12,594 requests a second, a third of each kind, the slowest 1% of
the lookups that asked every shard was 5.31 ms on four shards. The lookups that
knew their shard took 3.16 ms. Below capacity, the cost is small. It is the
ceiling that does not rise.

### Moving a part while people write

One company holds 20% of all tasks. Its part, with 401,034 rows of 12
companies, moves from one shard to the other. Its companies write 1,000 tasks
and read 500 lists a second. The move starts after 2 seconds. A list is short
when it lacks a task whose write was confirmed. A write is lost when it is
missing from the new shard at the end.

| Order | Move | Writes lost | Short lists | Pause |
| --- | --- | --- | --- | --- |
| Switch the table, then copy | 4,386 ms | 0 | 2,128 | none |
| Copy, then switch the table | 3,893 ms | 3,893 | 0 | none |
| Replicate, pause, mark, switch | 2,239 ms | 0 | 0 | 3.3 ms |

![Writes lost and short lists for each order of moving a part](charts/move.svg)

Copying first lost the writes of the whole copy: 3,893 ms at 1,000 a second.
The second time it lost 3,748 in 3,739 ms. Switching first showed short lists
for as long as the copy ran.

The pause was 3.3 ms, then 6.2 ms. The slowest 1% of writes during the
replicated move was 1.3 ms, and the slowest in a thousand 3.16 ms. People
writing to the part did not notice it.

One detail made it short. The shards commit without waiting for the disk, and
Postgres sends a change to a subscriber only after it is on the disk. At
first, the marker row waited for Postgres to write its log on its own
schedule, and the pause took 230 to 313 ms. The marker's own commit now waits
for the disk, which writes every change before it too.

### The large company

One company holds 30% of all tasks, on four shards. Every client reads the
newest 50 tasks of a company (80%) or writes one (20%). The test first finds how
many requests a second the split layout takes, then runs every layout at 60% of
that: 15,155 a second. "Beside" means the small companies on the large one's
shard.

| Layout | Large company, slowest 1% (read, write) | Beside | Elsewhere | Busiest shard |
| --- | --- | --- | --- | --- |
| Even, by company | 23.2 ms, 33.5 ms | 24.7 ms, 39 ms | 2.83 ms, 3.16 ms | 0.95 |
| A shard of its own | 3.92 ms, 6.6 ms | see below | 3.37 ms, 3.52 ms | 0.45 |
| Split by project | 40.7 ms, 35 ms | 25.8 ms, 39 ms | 27 ms, 33.5 ms | 0.93 |

The last column is the hardware threads the busiest shard used.

Spread evenly, the large company's shard ran at 0.95 while the others ran at
0.27, and the small companies beside it were as slow as the large one. With a
shard of its own, every group's slowest 1% was under 7 ms.

A shard of its own still holds the small companies that share the large one's
part, since a part moves whole. Here that was a few companies, with 92 reads
and 31 writes in 15 seconds. Their slowest write took 70 ms, but 31 writes are
too few to call that a slowest 1%.

Split by project, the large company's reads of its newest tasks asked all four
shards. Every shard did that work, and each rose to 0.9 threads. Everyone's
slowest 1% rose to between 20 and 42 ms. The split helps only when the large
company's lists name a project. A list of the whole company asks every shard.

### What these numbers do not show

- The shards run with `fsync`, `synchronous_commit` and `full_page_writes` off,
  and all of them share one disk. They measure the work of Postgres, not of a
  disk. A real shard that waits for its disk takes fewer writes.
- One client process holds the table of parts. With many servers, each must
  take the new table before writes to a moved part go on, and the pause grows
  with them.
- The move goes between two shards on one machine. Over a network the copy
  takes longer, and the pause gains a round trip.
- The data is 2 million tasks, not 6 TB. A copy that takes hours instead of
  seconds makes copying first lose hours of writes. It does not change which
  order is right.

## Comparison

There was no outside grading of this design. We compare the build with what our
own question, drill and concept page said before it.

The key, the table of parts and the order of moving were right. Two sentences
were wrong. The pause is milliseconds, not a second, and needs no compare step.
Splitting the large company is not free for the others: when its lists ask every
shard, every shard does the work. The texts now say both.

## Lesson

Split by the key that most requests carry, and move whole parts. A ninth shard
then moves a ninth of the data, and a move loses nothing if writes pause until
the new shard has caught up.
