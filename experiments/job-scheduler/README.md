---
title: Design a job scheduler
summary: Millions of planned jobs in one Postgres, started on time by two schedulers and run to the end by workers that may die.
source: https://lab.rising.sh/practice/job-scheduler/
started: 2026-12-14
question: job-scheduler
status: done
lesson: Let the database hold the plan and the queue, and start due jobs in large batches. Midnight is then decided by the number of workers, and by which jobs go first.
---

## Brief

Our own interview question asks for a scheduler that many teams share. A team
plans a job for a moment, or for every night at two, and the job runs.

The scale is 50 million waiting jobs and 2,000 starts a second, with 400,000
jobs planned for midnight. Nearly every job must start within 5 seconds of its
time. A job may start late, and it may run twice. It must never be forgotten.

The question and its drill gave their capacity figures as estimates. This
experiment builds the design and checks them.

## Design

- Postgres holds the jobs, each with the time of its next run. An index on that
  time has only the jobs that will run again.
- One statement starts a batch of due jobs: it writes a run for each, and moves
  each job to its next time. Two schedulers skip the rows that the other holds.
- The table of runs is the queue. A run without a worker is free, and a worker
  takes it with the same kind of statement.
- A worker machine has one row with the time until which it counts as alive.
  When that time passes, its row goes and all its runs are free again.
- Each time a run is taken, its try number grows. A result is accepted only
  from the worker and the try that hold the run.
- A job says whether its time is exact or whether it may wait. Workers take the
  exact ones first.
- The next time is counted from the first one, in the zone of the team. A step
  of hours is counted on UTC.

## Build

`src/` is the service:

- `schema.sql`: the jobs, the workers, the runs, and the function that works
  out the next time.
- `scheduler.ts`: starts what is due, and drops the machines that went silent.
- `worker.ts`: reports, takes runs and ends them.
- `run-scheduler.ts` and `run-worker.ts`: the two processes.

`bun run measure` starts a Postgres of its own, fills it with 10 million jobs,
runs everything in `bench/runs/`, and writes `results.json` and the charts. One
run compares the table with a queue in Redis, so it needs Linux, Postgres 18 and
Redis.

```sh
cd experiments/job-scheduler
bun run measure
```

`JOBS=1000000` makes a smaller table for a quick try. `JOBS=50000000` makes the
full one, which needs a fast disk.

The [lesson](../../skills/system-design/references/lessons/job-scheduler.md) goes
through the design step by step, with diagrams.

## Measurements

The runs used a 24-core server (AMD EPYC 7B13), twice, with 10 million waiting
jobs. Schedulers and workers were real processes, and Postgres wrote to the disk
at each commit. The tables show the first time. The text says where the second
time was different.

| Claim in our first text | Measured |
| --- | --- |
| Two schedulers start 2,500 jobs a second. | **Far too low.** They started 62,300. |
| Above that, split the jobs over several databases. | **Not needed for the starts.** Split when the finished runs outgrow one machine. |
| 400,000 jobs at midnight take the schedulers 160 seconds. | **No, 17 to 46.** The long line forms in front of the workers. |
| Exact jobs first keeps midnight on time. | **For most.** Their middle wait fell from 100 s to 0.4 s. One in 100 still waited 21 s. |
| A queue in Redis hands out runs faster. | **No.** The table was as fast, because both write the result to Postgres. |
| One row for each machine is enough to report. | **Yes.** It took 0.05 s, and a write for each run took 18.7 s. |
| A job is never forgotten and may run twice. | **Yes, both.** The second run is real and needs a key. |

### The batch decides how many jobs start

| Jobs in one transaction | Starts in a second, one scheduler |
| --- | --- |
| 1 | 615 |
| 10 | 5,180 |
| 100 | 22,700 |
| 1,000 | 37,400 |

Each transaction waits once for the disk. A second scheduler raised the rate to
62,300, and to 71,600 the second time. The second one must skip the rows that the
first one holds. When it waited for them, the two started 42,200.

Four schedulers started 56,300 one time and 111,000 the other, so we cannot say
what more than two of them bring.

![One scheduler starts 615 jobs a second one by one, and 37,400 with 1,000 in a transaction. 2,000 fall due.](charts/jobs-in-a-transaction.svg)

### The table is as good a queue as Redis

| Runs taken at once | Table in Postgres | Queue in Redis |
| --- | --- | --- |
| 1 | 5,430 a second | 5,490 |
| 10 | 9,010 | 9,800 |
| 100 | 10,100 | 8,620 |

With Redis, a sweep must put runs back that are in the table and not in the
queue. While workers were busy, ours queued 1,050,000 ids for 100,000 runs.

### Midnight is a line in front of the workers

The workers could start 5,000 runs a second, and 2,000 new ones arrived. Then
400,000 jobs came due at once.

| | Middle wait | Slowest 1% |
| --- | --- | --- |
| Every job is exact | 100 s | 147 s |
| One in ten is exact: the exact ones | 0.4 s | 21 s |
| One in ten is exact: the others | 124 s | 196 s |

The second time, the first row was 72 s and 121 s. The other two rows were
close to the first time.

The exact jobs alone are 40,000 at midnight. With 3,000 free starts a second
their line takes at least 13 seconds, so the slowest miss the five seconds of the
question. Only more workers or fewer exact jobs change that.

### One row for each machine

240 machines held 500 runs each. This is one round of their reports.

| | Time | Log on the disk |
| --- | --- | --- |
| A write for each run | 18.7 s | 46 MB |
| A statement for the runs of each machine | 0.65 s | 40 MB |
| A row for each machine | 0.05 s | 0.05 MB |

### An open transaction slows the scheduler

One round took 12 ms. After 40 seconds beside a transaction that somebody left
open, it took 103 ms, and 120 ms the second time. It was fast again as soon as that
transaction ended.

![The time to start 500 jobs climbs from 17 ms to 103 ms while a transaction is open, and falls back when it ends.](charts/open-transaction.svg)

### Nothing was forgotten

We killed both schedulers 26 times. 50,000 jobs became 50,000 runs. Then we
froze worker machines that held 600 runs. All of them started again on other
machines, and 189 wrote their output twice. The table kept only the result of
the last try.

A job for 2:30 in Berlin ran at 3:30 in the night when the clocks go forward,
and once in the night when they go back.

### What these numbers do not show

- The question has 50 million jobs. We measured 10 million, about 5 GB, which
  fits in memory. The full table did not load in an hour on the slow disk of the
  rented server.
- The jobs did nothing. Real ones take time and need many more workers.
- Everything ran on one machine, so no call crossed a network.

## Comparison

The first text counted the starts and called the database the limit. A large
batch makes the starts cheap, and then the workers are what midnight runs out
of. More schedulers do not help there. Asking the teams which jobs are exact
does, and it costs one column.

The table of runs replaced the queue that we had planned beside it. It is as
fast, and it removes the sweep.

## Lesson

Let the database hold the plan and the queue, and start due jobs in large
batches. Midnight is then decided by the number of workers, and by which jobs go
first.
