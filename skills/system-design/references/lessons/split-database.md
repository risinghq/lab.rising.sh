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

**How many databases?**

- 6 TB today and 2 TB a year are 12 TB in three years.
- A backup, a restore or a new index on a few terabytes takes hours. So we want about
  2 TB on each database. That is 6 to 8 of them.
- 30,000 writes a second over 8 databases are 3,750 each on average. The one with the
  largest company gets over 11,000: 9,000 from that company, which has 30% of everything, and
  its share of the rest.

**Why not copies?** A read replica is a full copy of the database that answers reads. Every
copy must take all 30,000 writes and hold all 12 TB. Only splitting the rows divides both.

## Core entities

```mermaid
erDiagram
  COMPANY ||--o{ TASK : owns
  SHARD ||--o{ TASK : stores
  TASK {
    string id PK "explained below"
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

Each database now holds a part of the rows. We call it a shard. Every row needs a rule
that says which shard has it. Try the three obvious ones:

- **By task id.** The rows spread evenly, but every list asks every shard.
- **By day.** Every new task goes to the newest shard while the others wait.
- **By company.** Its tasks lie together, so its lists come from one shard and a
  change to several of its tasks stays in one transaction.

The company is the key. Now turn it into a shard number. A hash turns the company's id
into a number that looks random, so the companies spread out. Then divide by the number of
shards and take the remainder:

```mermaid
flowchart LR
  U[Person] --> S["Server: hash(company) % 8"]
  S -->|remainder 0| D1[(Shard 1)]
  S -->|remainder 1| D2[(Shard 2)]
  S -->|"… to 7"| D8[(Shard 8)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class D1,D2,D8 new
```

The writes do divide. In our test, four shards took 3.3 times the writes of one.

## Design: adding a shard moves nearly everything

The eight shards fill up, and the tool needs one more. The rule changes from `% 8` to
`% 9`. Look at three companies whose hashes are 16, 17 and 18:

| Hash | `% 8` | `% 9`            |
| ---- | ----- | ---------------- |
| 16   | 0     | 7                |
| 17   | 1     | 8, the new shard |
| 18   | 2     | 0                |

**What breaks:** all three move, though only one goes to the new shard. We placed 10,000
companies this way and added a ninth shard. 88% of them had to move, to add one database.

## Design: a step between company and shard

**Fix:** hash each company into one of 1,024 parts. That number never changes. A small table
says which shard holds each part, and every server keeps a copy of it. A new shard
takes whole parts from the others, and only their rows in the table change.

```mermaid
flowchart LR
  C[Company] -->|hash| P["Part, 1 of 1,024"]
  P -->|table| S["Shard"]
  N[(Shard 9)]
  P -.->|"113 parts change shard"| N
  classDef new fill:#dbeafe,stroke:#2563eb
  class N new
```

With the same 10,000 companies, the ninth shard took 113 parts. That is a ninth, and
11.7% of the companies moved instead of 88%.

**Why 1,024?** There must be many more parts than shards will ever be, so that a part is
small enough to move in minutes. There must be few enough that the table fits in every
server's memory. Hundreds or thousands both work. Choose once, because changing the
number moves every company again.

**Cost:** there is a table to keep, and all servers must agree on it.

## Design: an id that finds its shard

**What is missing:** a link holds only the task's id, so there is no company to hash.
The server would have to ask every shard and keep the one answer.

**What breaks:** each link then costs work on every shard. In our test, four shards
answered no more links than one.

**Fix:** put the part's number in the id. Task `412-90017` is in part 412, so the server looks
up part 412 in the table and asks one shard. Four shards then answered 3.6 times the links
of one.

Do not put the shard's number there. A part can move to another shard, and the link must
still work. See [sharding](../concepts/sharding.md).

> **A good place to stop the first time.** You can now split a database, find every row and
> add a shard. Try the first three questions of the [drill](../quizzes/split-database.md). The deep dives below move a part while people write to it, and deal with the
> largest company.

## Deep dive: move a part while people write

Part 412 moves from shard 2 to shard 9. Its companies keep writing. There are two simple orders, and both
fail:

- **Change the table first.** Lists come from a shard that does not have the rows yet. In our test,
  almost half of them had rows missing.
- **Copy the rows first.** The writes made during the copy stay behind. We lost all 3,893 of them.

**Fix:** copy the part, and let the changes follow. The old database sends each later change to the new
one, in order. In Postgres this is built in, and is called logical replication.

**Cost:** the new shard is always a moment behind. So the switch itself needs care.

## Deep dive: switch without losing the last write

**What breaks:** a write reaches shard 2 just before the switch, and is still on its way to shard 9.

**Fix:** stop the writes to this part for a moment, and wait until the last change has arrived. To know
which one is the last, write a marker: an ordinary row that we can recognise. Changes arrive in order, so
when the marker is there, everything before it is there too.

```mermaid
sequenceDiagram
  participant S as Server
  participant A as Shard 2
  participant B as Shard 9
  Note over A,B: 1. the copy is done, changes follow
  Note over S: 2. pause writes to part 412
  S->>A: 3. write a marker row
  A->>B: the marker, after every change before it
  Note over S: 4. table says shard 9, writes go on
```

**Cost:** writes to this one part wait. With one server, the pause took 3 to 6 ms, and no
write or list was lost. More servers make it longer.

A part of small companies is about 4 GB in our 6 TB, and copies in minutes. The part with the
largest company takes hours.

## Deep dive: a server that missed the move

- **What breaks:** one of the servers still has the old table of parts. It writes to shard 2, and nobody
  looks there any more.
- **Fix:** shard 2 also knows which parts it has. After the move it refuses writes for part 412. The
  server gets an error, reads the table again and retries on shard 9.
- **Cost:** a check on every write.

## Deep dive: the move was a mistake

- **What breaks:** a day later, something is wrong on shard 9. The old rows are still on shard 2, but they
  miss every write of that day.
- **Fix:** compare the two copies before the switch. After it, let the changes flow the other way for some
  days, from shard 9 to shard 2. Then you can go back.
- **Cost:** shard 2 keeps the rows and does the writes a little longer.

## Deep dive: one company with a third of everything

The largest company shares a shard with many small ones. That shard is busy, the others
are idle, and every small company on it is slow too.

- **What breaks:** more shards do not help. A company stays whole in one part,
  so its shard is as full as before.
- **Fix:** move the small companies' parts away, so the largest company has a
  shard of its own. The table of parts makes that a few moves.
- **Cost:** one shard serves one customer, and it still has a limit.

In our test, the slowest 1% of the largest company's requests went from 23 to 34 ms down to
4 to 7 ms. Everyone else stayed at 3 to 4 ms.

## Deep dive: that company outgrows its shard

In three years, this company has 30% of 12 TB, which is 3.6 TB. That is more than the 2 TB we want on
one shard, so a restore takes too long.

- **Fix:** split this one company by project, over two or three shards. Give it several parts, and let
  the project decide which one. A list of one project still asks one shard. A new task gets the
  number of its part, so its link finds the shard as before.
- **The old links:** tasks from before the split all name one part. For those, the server asks each of
  the company's shards.
- **Cost:** a list of the whole company, or of one person in it, asks each of them too. If those shards also hold other
  companies, everyone pays. In our test, "everyone else" went from 3 ms to about 30 ms.

So wait until one shard is too small. Then give the company several shards of its own, and
send its requests by project.

## Other designs that work

- **Consistent hashing.** Shards and companies both hash to points on a circle, and a
  company belongs to the next shard along it. A new shard takes over only one stretch, and
  there is no table to keep. Moving one chosen company away is harder.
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
company gets a shard of its own today. In three years it reaches 3.6 TB, so I plan now to split it by project over two or three."

Now close the page and say it yourself.

## Built and measured

We built the split on real Postgres shards and moved parts while clients wrote
to them. The code, the results and the guesses the numbers proved wrong are in
the [split database experiment](../../../../experiments/split-database/).
