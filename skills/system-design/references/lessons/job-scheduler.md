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
- **What if the scheduler was down at the planned time?** The job runs late, once. Ten missed
  times of the same job are one late run, not ten.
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

Arithmetic:

- 50 million jobs of 500 bytes are 25 GB, which one Postgres holds.
- 2,000 starts a second are 170 million runs a day.
- If an average job takes a minute, 120,000 of them run at any moment. We assume that one machine
  runs 500 at a time, so that is 240 machines.
- Midnight, with 400,000 jobs, is 200 times an average second.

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
  S1[Scheduler] -->|"what is due?"| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class A,PG,S1 new
```

The scheduler is a small program. Each second it asks for the jobs whose next run is before now,
oldest first. An index on that time finds them without touching the other 50 million. For each
one, it writes a run and moves the job to its next time.

Ask for "before now", and not for "in this second". After ten minutes without a scheduler, the
jobs that were missed are then the first in the list. If a round finds more than it can take, the next
round starts at once.

**Take many at once.** With one job in each transaction, a scheduler started 615 jobs a second, and
we need 2,000. With up to 1,000 jobs in one transaction, it started 37,400. A transaction waits
for the disk once, however many jobs are in it.

## Design: a second scheduler

**What breaks:** if the only scheduler dies, nothing starts.

**Fix:** run two, and let both work all the time. They must not take the same job, and one clause of
SQL sees to that:

```sql
SELECT id FROM jobs
WHERE next_run <= now()
ORDER BY next_run
LIMIT 1000
FOR UPDATE SKIP LOCKED;
```

- `FOR UPDATE` locks the rows that this scheduler read, until its transaction ends.
- `SKIP LOCKED` passes over the rows that the other one has locked, and takes the next ones.

We killed schedulers 26 times in the middle of their work. They never started a job twice or
forgot one.

## Design: let the table of runs be the queue

**What is missing:** something has to do the work. A job can take two hours, and the scheduler must not
wait for it.

**Fix:** the scheduler only writes that a run is due. Workers, on other machines, take the runs from
there. A run that no machine has taken is free, and a worker takes it with the same kind of
statement.

```mermaid
flowchart LR
  S[Schedulers] -->|"write due runs"| PG[(Postgres: jobs, runs)]
  W[Workers] <-->|"take free runs, write the result"| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class W new
```

**Cost:** everything now rests on one Postgres. So a second machine holds a copy of it, and Postgres
confirms a planned job only when both have it. See [replication](../concepts/replication.md).

## Design: plan the next run when this one starts

Write the next time in the transaction that starts this run. Then each job has
exactly one next time, whatever stops in between.

**What if the last run still works?** Note that its time came. The next run starts when the old one
ends, and ten missed times are one run, not ten.

> **A good place to stop the first time.** Jobs now start on time and keep going. Try the first
> two questions of the [drill](../quizzes/job-scheduler.md). The deep dives below are about machines that
> die and about midnight.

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
  seconds to 60 seconds from now. When the time passes, a scheduler deletes the row, and all its
  runs are free. See [queues and retries](../concepts/queues-and-retries.md).
- **Cost:** a job waits up to a minute before it starts again. A shorter limit takes
  jobs from machines that were only slow.

**One row for a machine, not for a run.** 240 machines hold 120,000 runs. One write for each run
took 18.7 s, almost all of the 20 seconds that a round has. One row for each machine took
0.05 s.

## Deep dive: the worker that came back

Every time a run is taken, its try number goes up by one. Here is why.

Machine A was not dead. It froze for two minutes and goes on as if nothing had
happened. Machine B has the same run by now, and both write a result.

- **What breaks:** A believes that the run is still its own. It can freeze right
  after any check, so checking first does not help.
- **Fix:** the store refuses the old try. A result is written only `WHERE id = 7 AND
try = 1 AND worker = A`. No row matches any more, so A learns that it was late.
- **Cost:** none for our own table. But a mail that A sent is sent. Work outside
  needs a key that the other side checks, as in
  [charge a card once](../concepts/idempotent-payments.md).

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

## Deep dive: a job that always fails

- **What breaks:** a job has a mistake in its code. It fails, starts again and fails again, forever.
- **Fix:** wait longer before each new try, and stop after five. The team gets a message, and the run
  stays in the table with its error.
- **Cost:** somebody has to look at it and start it again by hand.

## Deep dive: midnight

400,000 jobs are planned for 0:00, because "every day" means midnight to most people.
The reminders for 0:01 start late every night.

- **What breaks:** the workers cannot take that many at once. Ours could start 5,000 runs a
  second, so a line of 400,000 forms, and the urgent ones stand in it like the rest.
- **Fix:** make the line shorter. Ask the team whether a job is exact or may wait. Spread the ones that may
  wait over an hour, at a minute worked out from the id of the job.
- **Cost:** those jobs start up to an hour late.

## Deep dive: exact jobs first

**What is left:** some jobs that may wait are still in the line, in front of exact ones.

**Fix:** give the exact runs a line of their own. The workers take from the other line only when nothing
exact waits.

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

We tested this second fix alone, with one midnight job in ten exact. Before it, half of all runs waited
over a minute. After it, half of the exact runs of that night started within 0.4 s.

## Deep dive: keep the promise of five seconds

One exact run in 100 still waited about 20 seconds, and we promised five. One job in ten was exact, so
40,000 exact runs stood in line at midnight.

- **What breaks:** the workers are too few.

| At midnight                 | Runs a second |
| --------------------------- | ------------- |
| Our workers can start       | 5,000         |
| The ordinary work needs     | 2,000         |
| Left for the 40,000 exact   | 3,000         |

- That takes 13 seconds.
- **Fix:** have workers for 10,000 starts a second at midnight, or let fewer jobs be exact.
- **Cost:** machines that are idle for the rest of the day. 10,000 a second is also the most that our
  table gave out, so test it first.

**The schedulers are a second line.** They needed 17 to 46 seconds to write down all 400,000 runs, because
the workers used the same database at that moment. So the schedulers must also write the exact runs first.

## Deep dive: the night the clocks change

A report runs every day at 2:30. One night in spring, the clock jumps from 2:00 to 3:00.

- **What breaks:** 2:30 does not exist that night. In autumn, it happens twice, and the report should run once.
- **Fix:** store the rule with the team's time zone, and work out each run from the first planned
  time. The spring run starts at 3:30, and the night after it is 2:30 again.
- **Every hour is different.** A rule such as "every hour" counts in UTC, the clock that never
  changes. Otherwise a job misses an hour.

## Deep dive: somebody reads for an hour

An analyst opens a transaction in the same database and leaves it open. Nothing is
locked, but the scheduler gets slower and slower.

- **What breaks:** Postgres keeps every old version of a row that an open transaction might still
  read. Each start leaves an old entry at the beginning of the index, where the scheduler looks.
  After 40 seconds, one round took 103 ms instead of 12.
- **Fix:** let reports read from a copy of the database, and set a limit on how long a transaction
  may stay open.
- **Cost:** a copy to run, and a report that is stopped when it takes too long.

## Other designs that work

- **A separate queue in Redis for the runs.** We tried it. Both ways handed out about 10,000 runs a
  second, because the result goes to Postgres either way. It is one more thing that can fail.
- **A queue with a delay.** Amazon SQS, a queue that you rent, can hold a message back for up to 15 minutes.
  It fits short delays, and it cannot cancel or list what it holds.
- **A list in Redis, ordered by time.** Pick it for short jobs that may be lost
  when Redis fails. The table of jobs must be elsewhere.
- **Cron on one machine.** This is the scheduler that every Linux has. Pick it for a handful of jobs that one team owns. Nobody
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

Now close the page and say it yourself.

## Built and measured

We built the design with 10 million waiting jobs and measured it on one server with
24 cores. The code, the results and the guesses the numbers proved wrong are in the
[job scheduler experiment](../../../../experiments/job-scheduler/).
