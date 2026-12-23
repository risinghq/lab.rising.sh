---
title: Job scheduler
summary: Millions of planned jobs that start on time, finish when a machine dies, and all want midnight.
---

# Worked example: a job scheduler

## The problem

Teams hand over work for later. Remind this patient on Friday at 9. Make that
report every night. The service starts each job at its time, on one of many
machines, and sees that it finishes.

- Scale: 50 million jobs wait for their time. 2,000 are due in an average
  second, and 400,000 exactly at midnight. A job runs for a second or for two
  hours.
- Out of scope: jobs that wait for other jobs, keeping the code of teams apart,
  and choosing a machine by its memory.

Four questions change the design. Ask them, then state the answer you assume:

- **How late may a job start?** Five seconds, for nearly every job. Some jobs
  only need to run "some time in the night".
- **May a job run twice?** Yes, after a failure. Its author must write it so that
  a second run does no harm. No system can promise exactly one run of somebody
  else's code.
- **What if the scheduler was down at the planned time?** The job runs late. It is
  never skipped.
- **May two runs of one job overlap?** No, unless the team says so. The next run
  waits, and at most one waits.

## Functional requirements

- A team plans a job for one time, or by a rule such as "every day at 2".
- It can cancel a job that has not started.
- It can read when a job ran and how it ended.

## Non-functional requirements

- Nearly every job starts within 5 seconds of its time.
- A planned job is never forgotten.
- A job that was started finishes, although its machine may die.

Arithmetic: 50 million jobs of 500 bytes are 25 GB, which one Postgres holds.
2,000 starts a second are 170 million runs a day. If an average job takes a
minute, 120,000 of them run at any moment. With 500 on each machine, that is 240
machines. Each must tell us that it is alive. Midnight is 200 times an average
second.

## Core entities

```mermaid
erDiagram
  JOB ||--o{ RUN : "is started as"
  WORKER ||--o{ RUN : holds
  JOB {
    bigint id PK
    string task
    string rule "and time zone"
    timestamp next_run "indexed"
    boolean exact
  }
  RUN {
    bigint id PK
    bigint job_id
    int try
    bigint worker "empty when free"
    string result
  }
  WORKER {
    bigint id PK
    timestamp alive_until
  }
```

- **Job:** what to run, with which values, the rule, and the time of the next run.
  An index on that time holds only the jobs that will run again.
- **Run:** one start of a job. It says which machine has it, which try this is, and
  how it ended.
- **Worker:** one machine, and the time until which it counts as alive.

## API

- `POST /jobs` with `{key, task, input, at}` or `{key, task, input, rule, zone}`
  returns `201 {id}`. The same key returns the same job.
- `GET /jobs/{id}/runs` returns the newest runs, with start, end and result.
- `DELETE /jobs/{id}` returns 204, or 409 when the job is already running.

## Design: ask for everything that is due

```mermaid
flowchart LR
  T[Teams] -->|plan| A[Job service]
  A --> PG[(Postgres: jobs by next run)]
  S1[Scheduler 1] -->|"next run before now?"| PG
  S2[Scheduler 2] -->|"next run before now?"| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class A,PG,S1,S2 new
```

One scheduler is fast enough, but if it dies then nothing starts. So we run two, and both work
all the time.

1. Each second a scheduler reads the jobs whose next run is before now, oldest
   first. The index gives them without touching the other 50 million.
2. One transaction takes up to 1,000 jobs. It writes a run for each and moves each
   job to its next time.
3. The second scheduler does the same. `FOR UPDATE SKIP LOCKED` makes it pass over
   the rows that the first one holds.

Ask for "before now", and not for "in this second". After ten minutes without a
scheduler, the jobs that were missed are then the first in the list.

The batch decides how fast this is:

| Jobs in one transaction | Starts in a second, one scheduler |
| ----------------------- | --------------------------------- |
| 1                       | 615                               |
| 10                      | 5,180                             |
| 100                     | 22,700                            |
| 1,000                   | 37,400                            |

A transaction waits once for the disk, however many jobs are in it.
[Hot counters](../concepts/hot-counters.md) uses the same trick for likes.

Two schedulers on one Postgres started 62,300 jobs a second. We killed them 26
times in the middle of their work, and they never started a job twice or forgot
one.

> **Common mistake:** splitting the jobs over several databases before you have
> measured one. Batched, a single Postgres plans far more jobs than we need.

## Design: let the table of runs be the queue

```mermaid
flowchart LR
  S[Schedulers] -->|"write a run, move the job"| PG[(Postgres: jobs, runs)]
  W[Workers] -->|"take free runs, next try number"| PG
  W -->|"result, with the try number"| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class W new
```

The scheduler only writes that a run is due. A worker takes it from there. So a job
of two hours holds up nobody.

A run without a machine is free. Workers take free runs with the same kind of
statement, and each take adds one to the try number.

Do you need a queue beside the database? We measured both ways to hand out runs:

| Runs taken at once | Table in Postgres | Queue in Redis |
| ------------------ | ----------------- | -------------- |
| 1                  | 5,430 a second    | 5,490          |
| 10                 | 9,010             | 9,800          |
| 100                | 10,100            | 8,620          |

About 10,000 a second is then the limit of the whole design, lower than what the
schedulers can plan.

The two are about the same, because the result has to be written to Postgres in both. The
second store adds one more way to fail: a run that is in the table and not in the
queue. Somebody must look for those and put them in again.

## Design: plan the next run when this one starts

Write the next time in the transaction that starts this run. Then each job has
exactly one next time, whatever stops in between.

- **Count from the first time, in the team's time zone.** Some nights have no 2:30,
  because the clocks go forward. That night the job runs at 3:30, and the night
  after at 2:30 again.
- **Count hours in UTC.** A job for "every hour" that counts on the local clock
  misses one when the clocks change.
- **If the last run still works, note that its time came.** The next run starts when
  the old one ends. Ten missed times are one run, not ten.

## Deep dive: the machine that went silent

A worker took a job of five minutes. After two minutes its machine loses power.

```mermaid
sequenceDiagram
  participant A as Machine A
  participant P as Postgres
  participant B as Machine B
  A->>P: take run 7 (try 1)
  A->>P: alive for 60 s more
  Note over A: power is gone
  Note over P: 60 s pass, the row of A is deleted
  Note over P: its runs are free again
  B->>P: take run 7 (try 2)
  B->>P: result of try 2
```

- **What breaks:** the run belongs to a machine that will never finish it.
- **Fix:** each machine is alive until a time in its row. It moves that time every 20
  seconds to 60 seconds from now. When the time passes, the row goes and all its
  runs are free. See [queues and retries](../concepts/queues-and-retries.md).
- **Cost:** a job waits up to a minute before it starts again. A shorter limit takes
  jobs from machines that were only slow.

One row for a machine is the part to remember. 240 machines with 500 runs each can
report in three ways:

| One round of reports                     | Time   | Log on the disk |
| ---------------------------------------- | ------ | --------------- |
| A write for each run                     | 18.7 s | 46 MB           |
| A statement for the runs of each machine | 0.65 s | 40 MB           |
| A row for each machine                   | 0.05 s | 0.05 MB         |

The first way needs all of the 20 seconds that one round has.

## Deep dive: the worker that came back

Machine A was not dead. It froze for two minutes and goes on as if nothing had
happened. Machine B has the same run by now, and both write a result.

- **What breaks:** A believes that the run is still its own. It can freeze right
  after any check, so checking first does not help.
- **Fix:** the store refuses the old try. A result is written only `WHERE id = 7 AND
try = 1 AND worker = A`. No row matches any more, so A learns that it was late.
- **Cost:** none for our own table. But a mail that A sent is sent. Work outside
  needs a key that the other side checks, as in
  [idempotent payments](../concepts/idempotent-payments.md).

We froze machines that held 600 runs. Every result in the table came from the last
try. Outside of it, 46 and 189 outputs were written twice in our two runs.

## Deep dive: died after 3,100 customers

A job charges 8,000 customers. After 3,100 its machine dies, and the job starts
again with the first customer.

- **What breaks:** 3,100 people pay twice. The scheduler did what it promised.
- **Fix:** each charge has a key made of the customer and the month. The payment
  company returns the old result for a key it knows.
- **Better:** one job makes 80 jobs of 100 customers. A failure repeats 100 at most,
  and many machines share the work.

## Deep dive: midnight

400,000 jobs are planned for 0:00, because "every day" means midnight to most people.
The reminders for 0:01 start late every night.

```mermaid
flowchart LR
  J["400,000 jobs for 0:00"] --> S[Schedulers]
  S -->|exact| E[Runs that must be on time]
  S -->|may wait| L[Runs for later]
  E -->|first| W[Workers]
  L -->|when nothing exact waits| W
  classDef new fill:#dbeafe,stroke:#2563eb
  class E,L new
```

- **What breaks:** the workers, and not the schedulers. Ours could start 5,000 runs a
  second, with 2,000 new ones arriving. Half of all runs waited 72 to 100 seconds or
  more, and the exact ones waited like the rest.
- **Fix:** ask the team. A job says if its time is exact or if it may wait. Schedulers
  and workers take the exact ones first. Spread the others over an hour, at a minute
  worked out from the id of the job.
- **Cost:** the jobs that may wait start up to an hour late. Without the spread, the
  middle one waited about 125 s.

With one midnight job in ten exact, half of the exact runs started within 0.4 s. But 1
in 100 waited about 20 seconds, and we promised five. Forty thousand exact jobs are
still a line, and 3,000 free starts a second need at least 13 seconds for it.
To keep the promise, have workers for 10,000 starts a second at midnight, or let fewer
jobs be exact. That rate is also the most that our table gave out, so test it first.

The schedulers are not the slow part. They wrote down all 400,000 midnight runs in
17 seconds one time and 46 the other. That is slower than the 62,300 a second above,
where the schedulers had Postgres to themselves. At midnight the workers use it too.
The long line forms after that, in front of the workers.

## Deep dive: somebody reads for an hour

An analyst opens a transaction in the same database and leaves it open. Nothing is
locked. The scheduler still gets slower and slower.

Postgres keeps every old version of a row that an open transaction might still read.
Each start moves a job in the index and leaves an old entry at its beginning, and
the beginning is where the scheduler looks. One round took 12 ms. After 40 seconds
beside the open transaction it took 103 ms, and it was fast again when that
transaction ended.

- **Fix:** let reports read from a copy of the database. Set a limit for an open
  transaction (`idle_in_transaction_session_timeout`, and `transaction_timeout` since
  Postgres 17).
- **Alarm:** watch the age of the oldest transaction, beside the delay of the oldest
  due job.

## Other designs that work

- **A queue with a delay.** Amazon SQS can hold a message back for up to 15 minutes.
  It fits short delays, and it cannot cancel or list what it holds.
- **A sorted set in Redis, ordered by time.** Pick it for short jobs that may be lost
  when Redis fails. The table of jobs must be elsewhere.
- **Cron on one machine.** Pick it for a handful of jobs that one team owns. Nobody
  takes over when the machine is off.
- **Jobs split by id over several databases.** Two schedulers for each part. Pick it
  when the finished runs, and not the starts, outgrow one machine.

## Say it in a minute

"All jobs are in one Postgres, with an index on the next time. Two schedulers ask
each second for everything that is due before now, so a missed job is the first they
find. One transaction writes up to a thousand runs and the next time of each job.
The table of runs is the queue. A worker takes free runs, and its machine has one row
that says until when it is alive. When it goes silent, its runs are free, and the next
one gets a higher try number. A result with an old number is refused. Every job may
run twice, so charges need a key. Midnight is a problem of the workers. Jobs say if
they are exact, and the exact ones go first."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/job-scheduler/).

## Built and measured

We built the design with 10 million waiting jobs and measured it on one server with
24 cores. The code, the results and the guesses the numbers proved wrong are in the
[job scheduler experiment](../../../../experiments/job-scheduler/).
