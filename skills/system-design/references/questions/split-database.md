---
title: Split a database
level: advanced
summary: One database no longer holds the tasks of 10,000 companies. Split it, find every row again, and keep the largest customer from filling one database.
brief: >-
  A tool where companies keep their tasks has grown out of its one database.
  The disk is nearly full and the writes at the busiest hour are more than one
  machine takes. Most companies are small, and one has almost a third of all
  tasks. Design how the data is split over several databases, how each request
  finds its rows, how a database is added later, and what happens to the
  largest company.
scale:
  - figure: "10,000"
    label: companies, from 5 people to 40,000
  - figure: 6 TB
    label: of tasks today, and 2 TB more each year
  - figure: 30,000
    label: writes a second at the busiest hour
  - figure: 30%
    label: of all tasks belong to one company
functional:
  - Create, change and close a task.
  - List the tasks of a company, of a project, or of one person.
  - Open one task from a link that holds its id.
  - Add a database without stopping the tool.
nonFunctional:
  - A list of one company's tasks stays as fast as it is today.
  - No write is lost while data moves between databases.
  - The largest company does not slow down the others.
  - Adding a database moves as little data as possible.
outOfScope:
  - Search across the text of all tasks.
  - Reports over all companies. A copy of the data serves them.
  - Backups and copies in other regions.
concepts:
  - sharding
  - replication
  - capacity-arithmetic
lesson: split-database
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the tool must do, in three to five short sentences. Cover who
      looks at a task and what they usually ask for, what a link to one task
      tells you, and what must be possible as the data grows.
    points:
      - id: whose-tasks
        required: true
        text: Who reads what.
        ask: Who looks at a task, and what do they usually ask for?
        answer: People inside one company. They ask for the tasks of their company, a project, or a person in it.
      - id: by-link
        required: true
        text: The one request without a company.
        ask: Somebody opens a link to one task. What does the request know?
        answer: Only the task's id. Nothing else in the link says whose task it is.
      - id: grow
        required: true
        text: The tool grows while it runs.
        ask: In a year the data has grown by a third. What must be possible without a night of downtime?
        answer: Add a database and move part of the data to it while people work.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Say which limits one machine meets, with numbers, and why replicas, which
      are full copies of the database, do not solve them. Then say what may never
      happen to a company's tasks while they move.
    points:
      - id: why-split
        required: true
        text: Says why one machine is not enough.
        ask: Replicas copy every write. Why do they not solve this?
        answer: Every replica still takes all 30,000 writes and holds all 6 TB. Only splitting the rows divides the writes and the size.
        concept: replication
      - id: tried-first
        required: false
        text: Names the cheaper steps first.
        answer: Indexes, a cache, replicas for reads, moving files out, and a larger machine. Splitting takes away joins and transactions across the data, so it comes last.
        concept: sharding
      - id: no-lost-writes
        required: true
        text: Moving data is not a reason to lose it.
        ask: A company's tasks move to another database while people write to them. What may never happen?
        answer: A write that was confirmed is gone afterwards, or a list shows fewer tasks than were written.
      - id: arithmetic
        required: false
        text: Works out how many databases.
        answer: 6 TB and 2 TB a year make 12 TB in three years. At about 2 TB a database, that is 6 to 8 databases, and the writes then spread to under 5,000 a second each.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 3
    prompt: >-
      Name what you store for a task, and the field that decides where it lives.
      Then say how a server knows which database to ask.
    points:
      - id: task
        required: true
        text: A task and the field it is split by.
        ask: What do you store for a task, and which field decides where it lives?
        answer: "Task: id, company, project, person, title, state, time. The company decides where it lives."
      - id: part-table
        required: true
        text: A table from part to database.
        ask: How does a server know which database holds a company?
        answer: The company's id is hashed to one of 1,024 parts, and a small table says which database holds each part. Every server keeps a copy.
        concept: sharding
  - kind: api
    minutes: 3
    prompt: >-
      Give the calls to list tasks, to create one and to open one by its link.
      Say how the server knows the database for each of them, also when the call
      has only the id of a task.
    points:
      - id: company-in-path
        required: true
        text: Requests carry the company.
        ask: What do the calls look like, so that the server knows the database before it asks anything?
        answer: GET /companies/{company}/tasks?project=…&person=… and POST /companies/{company}/tasks. The company is in the path.
        concept: resource-apis
      - id: id-names-part
        required: true
        text: An id that finds its own database.
        ask: GET /tasks/{id} has no company. How does the server find the task without asking every database?
        answer: The task id carries its part, such as in its first bits. The server reads the part from the id and looks it up in the table.
        concept: sharding
  - kind: design
    title: Choose the key
    minutes: 6
    scenario: >-
      Nine of ten requests ask for the tasks of one company. You can split by the
      task id, by the day a task was made, by the person, or by the company.
    prompt: >-
      Choose one of the four, and say what the most common request costs with
      it. Then say what goes wrong with each of the others.
    points:
      - id: by-company
        required: true
        text: Splits by company.
        ask: Which key keeps the most common request on one database?
        answer: The company. Its list then comes from one database, and a change across several of its tasks stays in one transaction.
        concept: sharding
      - id: other-keys
        required: true
        text: Says what goes wrong with the others.
        ask: What happens to the company list with the task id, and to the writes with the day?
        answer: By task id, every list asks every database. By day, all new tasks go to the newest database and the others sit idle.
      - id: ask-all-cost
        required: false
        text: Knows that asking every database gets worse as they grow.
        answer: A request that asks every database does the work once on each. Adding databases adds work to it instead of dividing it. Measured, four shards found 150,780 tasks a second by an id that named its shard, and 38,003 by one that did not, fewer than one shard.
  - kind: design
    title: Add a ninth database
    minutes: 5
    scenario: >-
      You have 8 databases and add a ninth. The rows were placed with
      hash(company) % 8: a number made from the company's id is divided by 8, and
      the remainder names the database.
    prompt: >-
      Work out how many companies must move if the rule becomes hash(company) %
      9. Then say how you would place the rows so that far fewer have to.
    points:
      - id: modulo-moves
        required: true
        text: Sees what a change of the divisor does.
        ask: How many companies must move when the rule becomes hash(company) % 9?
        answer: About 8 of every 9. Nearly every company gets another remainder. Measured on 10,000 companies, 88.5% moved.
        concept: sharding
      - id: parts-move
        required: true
        text: Moves whole parts.
        ask: How do you add the ninth with less moving?
        answer: Place 1,024 parts, not companies. The ninth database takes about 113 parts from the others, and the remaining 911 stay where they are. Measured, that moved 11.4% of the tasks.
        concept: sharding
  - kind: deep-dive
    title: Move a part while people write
    minutes: 6
    prompt: >-
      Part 412 moves from database 2 to database 9. Its companies write all the
      time. In which order do you copy the rows and change the table, and what
      does each wrong order break?
    points:
      - id: switch-first
        required: true
        text: Knows what switching first breaks.
        ask: You change the table first and copy afterwards. What does a reader see?
        answer: Lists from database 9 that miss tasks until the copy is done.
      - id: copy-first
        required: true
        text: Knows what copying first breaks.
        ask: You copy first and change the table afterwards. What happens to a task written during the copy?
        answer: It stays on database 2 after the switch. People wrote it and it is gone for them.
      - id: replicate-then-pause
        required: true
        text: Follows the changes, then stops this part briefly.
        ask: What order loses nothing and shows nothing short?
        answer: Copy the part and keep sending every change made after the copy began. When database 9 has caught up, stop writes to part 412, wait for the last change to arrive, change the table and let writes go on. Only this part waits, for a few milliseconds.
        concept: replication
      - id: know-caught-up
        required: false
        text: Proves the copy is complete before the switch.
        answer: Write a marker row on database 2 after writes stop. When it appears on database 9, every earlier change has arrived too.
  - kind: deep-dive
    title: One company with a third of everything
    minutes: 5
    prompt: >-
      One company has 30% of all tasks and lives on database 3. That database is
      at 95% and the others at 20%. The other companies on it are slow too. A
      colleague wants to double the number of databases. Does that help, and
      what do you do?
    points:
      - id: more-shards-no-help
        required: true
        text: Sees that more databases do not help.
        ask: Would twice as many databases help?
        answer: No. A company stays whole in one part, so database 3 holds the same company and is as full as before.
      - id: own-database
        required: true
        text: Gives the large company room.
        ask: What do you change for the small companies that share database 3?
        answer: Move their parts to other databases, so the large company has database 3 to itself. The table of parts makes it a few moves.
        concept: sharding
      - id: split-further
        required: true
        text: Splits the giant itself when one database is too small for it.
        ask: How large is this company in three years? Does it still fit in one database?
        answer: It has 30% of 12 TB, which is 3.6 TB, and 9,000 of the 30,000 writes a second. The writes would fit on one database, but we want about 2 TB on each. So its tasks are split by project over two or three. A list of the whole company then asks each of them.
---

Every server has the **table of parts**. A request names the company, or a task
id that carries its part. The server hashes the company to one of 1,024
**parts**, reads which **shard** holds that part, and asks only that shard.

```mermaid
flowchart LR
  U[Person] --> S[Server]
  S -->|company or id to part| T[Table of parts]
  S -->|one shard| D1[(Shard 1)]
  S --> D2[(Shard 2)]
  S --> D8[(Shard 8)]
  D2 -.->|replicate one part| D9[(Shard 9)]
```

## Placing the rows

The key is the company. Its tasks lie together on one shard, so its lists and
its transactions stay there. A task id carries its part, so a link finds its
shard without asking all of them.

## Adding a shard

A new shard takes whole parts from the others, the fullest first. With 8 shards and a
ninth, about 113 parts move, and the rest stays.

## Moving a part

The part is copied to the new shard, and its changes follow by logical
replication. When the copy has caught up, writes to this one part pause. A
marker row is written on the old shard, and when it arrives on the new one, the
table changes and writes go on. In our build the pause took 3 to 6 ms.

## The largest company

The large company keeps a shard to itself, and the parts of the small companies
move away from it. In three years it reaches 3.6 TB, more than we want on one shard,
because a restore would take too long. Its tasks are then split by project over two or three, and
its requests name the project. A list of the whole company asks each of its shards.

## Trade-offs

- A transaction across two companies is not possible. Nothing in the tool needs
  one.
- Reports over all companies run on a copy of the data.
- Every server needs the new table of parts, so the pause grows with the number of
  servers. The old shard refuses writes from one that missed it.
