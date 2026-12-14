---
title: Design a job scheduler
summary: Millions of planned jobs in one Postgres, started on time by two schedulers and run to the end by workers that may die.
source: https://lab.rising.sh/practice/job-scheduler/
started: 2026-12-14
status: building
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
