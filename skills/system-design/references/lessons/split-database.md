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

Arithmetic: 6 TB and 2 TB a year are 12 TB in three years. A backup, a restore or a
new index on a few terabytes takes hours, so we want about 2 TB on each database or
less. That is 6 to 8 databases. 30,000 writes a second over 8 are under
4,000 each. Replicas do not help here: every replica takes all 30,000 writes and
holds all 12 TB. Only splitting the rows divides both.

## Core entities

```mermaid
erDiagram
  COMPANY ||--o{ TASK : owns
  SHARD ||--o{ TASK : stores
  TASK {
    bigint id PK
    int company
    int project
    string title
    bool done
  }
```

- **Task:** a title, whether it is done, its project and its company.
- **Company:** the customer who owns the tasks.
- **Shard:** one of the databases, with a share of all the tasks.

## API

- `GET /companies/{company}/tasks?project=…&person=…` lists tasks. The company
  is in the path, and the design below needs it there.
- `POST /companies/{company}/tasks` creates one.
- `GET /tasks/{id}` opens one from a link. It names no company, so finding the shard
  is a problem of its own.

## Design: split by the company

```mermaid
flowchart LR
  U[Person] --> S["Server: hash(company) % 4"]
  S --> D1[(Shard 1)]
  S --> D2[(Shard 2)]
  S --> D3[(Shard 3)]
  S --> D4[(Shard 4)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class D1,D2,D3,D4 new
```

Every row needs a rule that says which shard has it. Try the three obvious ones:

- **By task id.** The rows spread evenly, but every list asks every shard.
- **By day.** Every new task goes to the newest shard while the others wait.
- **By company.** Its tasks lie together, so its lists come from one shard and a
  change to several of its tasks stays in one transaction.

The company is the key. The simplest rule turns its id into a number with a hash and
takes the remainder: with four shards, `hash(company) % 4`.

We wrote new tasks as fast as the shards took them. Each shard was one Postgres
on one core, with waiting for the disk turned off, so only the ratio between the
rows counts:

| Shards | Writes a second |
| ------ | --------------- |
| 1      | 26,706          |
| 2      | 50,006          |
| 4      | 87,371          |

The writes divide. Four shards took 3.3 times as many as one.

## Design: a ninth shard moves a ninth

The tool grows to eight shards, and then it needs one more. The rule changes from
`% 8` to `% 9`, and nearly every company gets another remainder. Almost all the data
has to move to add one database.

**What is missing:** a step between the company and the shard. Hash each company into
one of 1,024 parts, and that never changes. A small table says which shard holds each
part, and every server keeps a copy. A new shard takes whole parts from the fullest
ones, and only their rows in the table change.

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

The remainder moved about 8 of every 9 companies. The table moved 113 parts, a
ninth, and the shards stayed as even as before.

## Design: an id that finds its shard

**What is missing:** a link holds only the task's id, so there is no company to hash.
If the id says nothing about where the task lives, the server asks every shard and
keeps the one that answers.

| Shards | Id names the part, a second | Id names nothing, a second |
| ------ | --------------------------- | -------------------------- |
| 1      | 41,980                      | 42,102                     |
| 2      | 81,670                      | 42,450                     |
| 4      | 150,780                     | 38,003                     |

A request that asks every shard does its work once on each, so more shards add
nothing to it, and the extra round trips cost a tenth.

Put the part in the id, such as in its first bits, and a link asks one shard. Do not
put the shard there. A part can move to another shard, and the link must still work.
See [sharding](../concepts/sharding.md).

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
  second. The writes fit, but we want about 2 TB on a shard. It needs two or three.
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
