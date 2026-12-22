---
title: Split a database
summary: Split the tasks of 10,000 companies over several databases, find each row again, add a database while people write, and keep one huge company from slowing the rest.
---

# Worked example: split a database

## The problem

A tool where companies keep their tasks has outgrown its one database. The disk
is nearly full, and the busiest hour brings more writes than one machine takes.
Most companies are small. One holds almost a third of all tasks.

- Scale: 10,000 companies, 6 TB of tasks today and 2 TB more each year, 30,000
  writes a second at the busiest hour.
- Out of scope: search over the text of all tasks, reports over all companies,
  backups and copies in other regions.

Four questions change the design. Ask them, then state the answer you assume:

- **What do most requests name?** One company. Nine of ten ask for the tasks of
  one company, one of its projects, or one of its people.
- **Which request names no company?** A link to one task. It holds only the
  task's id.
- **How large is the largest customer?** 30% of all tasks. No even split of
  companies can make its shard as light as the others.
- **May writes stop while data moves?** For one company, for a moment. Not for
  everyone, and not for minutes.

## Functional requirements

- Create, change and close a task.
- List the tasks of a company, a project or a person.
- Open one task from a link that holds its id.
- Add a database without stopping the tool.

## Non-functional requirements

- A company's list stays as fast as it is today.
- No confirmed write is lost while data moves.
- The largest company does not slow down the others.
- A new database moves as little data as possible.

Arithmetic: 6 TB and 2 TB a year are 12 TB in three years. At about 2 TB a
database, that is 6 to 8 databases. 30,000 writes a second over 8 are under
4,000 each. Replicas do not help here: every replica takes all 30,000 writes and
holds all 12 TB. Only splitting the rows divides both.

## Core entities

```mermaid
erDiagram
  COMPANY ||--o{ TASK : owns
  PART ||--o{ COMPANY : "holds, by hash"
  SHARD ||--o{ PART : "holds, by table"
  TASK {
    bigint id PK "names its part"
    int company
    smallint part "one of 1,024"
    int project
    string title
    bool done
  }
  PART {
    smallint id PK
    int shard
  }
```

- **Task:** the company decides where it lives. Its id carries its part, so a
  link finds the shard on its own.
- **Part:** one of 1,024. A company's id hashes to a part and stays there.
- **Table of parts:** 1,024 numbers, one shard for each part. Every server keeps
  a copy.

## API

- `GET /companies/{company}/tasks?project=…&person=…` lists tasks. The company
  in the path names the shard before anything is asked.
- `POST /companies/{company}/tasks` creates one.
- `GET /tasks/{id}` opens one from a link. The part is read from the id.

## Design: split by the company

```mermaid
flowchart LR
  U[Person] --> S[Server]
  S -->|"company → part → shard"| T[Table of parts]
  S --> D1[(Shard 1)]
  S --> D2[(Shard 2)]
  S --> D3[(Shard 3)]
  S --> D4[(Shard 4)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class T new
```

The company is the key. Its tasks lie together, so its lists come from one shard
and a change to several of its tasks stays in one transaction. Split by task id,
every list asks every shard. Split by day, every new task goes to the newest
shard while the others wait.

We wrote new tasks as fast as the shards took them. Each shard was one Postgres
on one core, with waiting for the disk turned off, so only the ratio between the
rows counts:

| Shards | Writes a second |
| ------ | --------------- |
| 1      | 26,706          |
| 2      | 50,006          |
| 4      | 87,371          |

The writes divide. Four shards took 3.3 times as many as one.

## Design: an id that finds its shard

A link holds only the task's id. If the id says nothing about where the task
lives, the server asks every shard and keeps the one that answers.

| Shards | Id names the part, a second | Id names nothing, a second |
| ------ | --------------------------- | -------------------------- |
| 1      | 41,980                      | 42,102                     |
| 2      | 81,670                      | 42,450                     |
| 4      | 150,780                     | 38,003                     |

A request that asks every shard does its work once on each. More shards add
nothing to it, and the extra round trips cost a tenth. Lookups by an id that
names nothing stop growing at one shard's worth, however many shards you add.
Put the part in the id, such as in its first bits, and a link asks one shard.
See [sharding](../concepts/sharding.md).

## Design: a ninth shard moves a ninth

With `hash(company) % 8`, the eight shards become nine and nearly every company
gets another remainder. Place 1,024 parts instead, and let the new shard take
whole parts from the fullest ones.

```mermaid
flowchart LR
  C[Company] -->|hash| P["Part, 1 of 1,024"]
  P -->|table| S["Shard"]
  N[(Shard 9)]
  P -.->|"113 parts change shard"| N
  classDef new fill:#dbeafe,stroke:#2563eb
  class N new
```

We placed 10,000 companies both ways and added a ninth shard:

| Placing                | Companies moved | Tasks moved |
| ---------------------- | --------------- | ----------- |
| `hash % 8`, then `% 9` | 88.5%           | 87.5%       |
| A table of 1,024 parts | 11.7%           | 11.4%       |

The modulo moved about 8 of every 9 companies. The table moved 113 parts, a
ninth, and the shards stayed as even as with the modulo.

## Deep dive: move a part while people write

Part 412 moves from shard 2 to shard 9. Its companies keep writing.

```mermaid
sequenceDiagram
  participant S as Server
  participant A as Shard 2
  participant B as Shard 9
  A->>B: copy part 412, then every later change
  Note over S: pause writes to part 412
  S->>A: write a marker row
  A->>B: the marker, after every change before it
  Note over S: table says shard 9, writes go on
```

- **What breaks:** change the table first, and lists come from a shard that does
  not have the rows yet. Copy first, and the writes made during the copy stay
  behind.
- **Fix:** copy the part and follow its changes with logical replication. When
  the copy is done, pause writes to this one part, write a marker row on the old
  shard, and switch when the marker arrives. Changes arrive in order, so the
  marker proves that the rest did too.
- **A server that missed the new table:** the old shard refuses writes for the
  part. The server gets an error, reads the table again and retries.
- **The way back:** replicate the part from the new shard to the old one for some
  days. The old rows alone miss every new write.
- **Cost:** one part waits for a few milliseconds, longer with more servers.

We moved a part of 401,034 rows while its companies wrote 1,000 tasks and read
500 lists a second:

| Order                            | Writes lost    | Short lists    | Pause     |
| -------------------------------- | -------------- | -------------- | --------- |
| Switch, then copy                | 0              | 2,128 of 4,645 | none      |
| Copy, then switch                | 3,893 of 8,950 | 0              | none      |
| Replicate, pause, marker, switch | 0              | 0              | 3 to 6 ms |

Copying first lost every write of the copy's 3.9 seconds. A normal part is
about 6 GB and copies in minutes. The part of the large company takes hours,
and so does the loss.

The marker shows that every change has arrived. A compare of the two copies, run
before the pause, still finds a mistake in the copy or its filter. One detail keeps the pause short. The
marker's commit must wait for the disk, because Postgres sends only changes
that are on the disk. Without that, the pause took 230 to 313 ms.

> **Common mistake:** comparing the two copies while writes are stopped. Compare
> before the pause. The pause then needs only the marker.

## Deep dive: one company with a third of everything

The large company lives on shard 3 of 4. Its shard is busy and the others idle,
and every small company on shard 3 is slow too.

- **What breaks:** more shards do not help. A company stays whole in one part,
  so its shard is as full as before.
- **Fix:** move the small companies' parts away, so the large company has a
  shard of its own. The table of parts makes that a few moves.
- **Then split it by project.** In three years 30% is 3.6 TB and 9,000 writes a
  second, too much for one shard. It needs two or three.
- **Cost:** a list of the whole company then asks each of its shards.

We sent the same requests to three layouts: 80% lists of a company's newest
tasks and 20% writes. The slowest 1% of each group:

| Layout                         | Large company | Small companies on its shard | Everyone else |
| ------------------------------ | ------------- | ---------------------------- | ------------- |
| Even, by company               | 23 to 34 ms   | 25 to 39 ms                  | 3 ms          |
| A shard of its own             | 4 to 7 ms     | too few left to measure      | 3 to 4 ms     |
| Large company split by project | 35 to 41 ms   | 26 to 39 ms                  | 27 to 34 ms   |

A shard of its own fixed it. Splitting by project made everyone slow, because
each list of the large company's newest tasks asked all four shards, and every
shard did that work. Split it only when one shard is too small for it, and send
its requests by project.

> **Common mistake:** saying that splitting the large company costs it and
> nobody else. Its company-wide lists then ask every shard, so everyone pays.

## Other designs that work

- **A ring of points instead of a table.** Consistent hashing also moves only a
  share of the keys, with no table to keep. Moving one company away from a
  large one is harder.
- **A database that splits for you.** Citus and Vitess move the parts when you
  tell them to. CockroachDB and Spanner do it alone, and also split a part that
  gets busy. You still choose the key: a large company spreads over servers only
  if the key goes on after the company's id.
- **One database per large customer.** Simple to reason about, and costly to
  run when there are thousands of them.

## Say it in a minute

"Replicas do not divide writes, so I split the rows. Nine of ten requests name a
company, so the company is the key: its lists and transactions stay on one
shard. Its id hashes to one of 1,024 parts, and a small table says which shard
holds each part. A task id carries its part, so a link asks one shard. A ninth
shard takes 113 parts, a ninth of the data. To move a part I replicate it,
pause writes to that part, write a marker on the old shard and switch when the
marker arrives, which took milliseconds in our test with one server. The large
company gets a shard of its own today. In three years it reaches 3.6 TB and
9,000 writes a second, so I plan now to split it by project over two or three."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/split-database/).

## Built and measured

We built the split on real Postgres shards and moved parts while clients wrote
to them. The code, the results and the guesses the numbers proved wrong are in
the [split database experiment](../../../../experiments/split-database/).
