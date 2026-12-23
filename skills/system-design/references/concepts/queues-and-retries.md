---
title: Queues, retries and work done twice
family: load
lesson: notifications
summary:
  Move slow work out of the request, survive a worker that dies, and stop a bad
  job from blocking the rest.
---

# Queues, retries and work done twice

A person uploads a photo and the server has to make five smaller copies. If the
request does that work, the person waits for it. If the server dies halfway,
nobody finishes it. Put the job in a queue and answer at once. A worker does the
job later.

## What a queue gives you

It separates the speed of arrival from the speed of work. Suppose 3,000 jobs a
second arrive for ten minutes and the workers finish 2,000 a second. The queue
grows by 1,000 a second to 600,000 jobs. When arrival falls to 500 a second, the
workers gain 1,500 a second and need 400 seconds to catch up.

A queue does not add capacity. If jobs always arrive faster than workers finish
them, the queue grows until something breaks.

## A queue that never gets shorter

Give the queue a limit. When it is full, refuse new jobs and tell the sender to slow down. This is
called backpressure.

## A worker that dies

The worker takes a job, and the queue hides the job from the others for a set
time. When the worker finishes, it deletes the job. When it dies, the time runs
out and the queue shows the job again.

```mermaid
sequenceDiagram
  participant Q as Queue
  participant A as Worker A
  participant B as Worker B
  Q->>A: job 7, hidden for 60 s
  Note over A: dies after 10 s
  Note over Q: 60 s are over
  Q->>B: job 7 again
  B->>Q: done, delete job 7
```

The hidden time must be longer than the job takes. If a job needs 90 seconds and
the queue hides it for 60, a second worker starts it while the first still
works. Long jobs extend their time while they run.

A short time has a cost, and so has a long one. With one hour, the job of a dead
worker waits for up to an hour.

## No job runs exactly once

Worker A can finish the work and die before it deletes the job. The queue cannot
tell this from a worker that did nothing, so it gives the job out again. This is
called at-least-once delivery.

No queue can promise that work outside it happens exactly once. So make a second
run harmless, and the result is the same as if it had:

- Give each job an id. Store the id in the same transaction as the result, with
  a unique constraint. The second run finds it and stops.
- Write the result to a place that depends only on the job, such as
  `photo-42/small.jpg`. A second run writes the same file.
- When the job calls another company, send the job's id as the idempotency key.

## Retry with care

A mail provider is down for a minute. Ten thousand jobs fail and try again at
once, and again, so the provider gets more calls than on a normal day.

- **Wait longer each time**: 1 s, 2 s, 4 s, up to a limit.
- **Add a random part.** Without it, jobs that failed together retry together.
- **Retry only what can succeed.** A timeout may work next time. An invalid
  address never will.

## A job that always fails

One job has a file that crashes the worker. It returns to the queue and crashes
the next worker, without end. After five tries, move it to a separate queue, the
dead letter queue. Raise an alarm when something lands there. A person repairs
the cause and sends the jobs back.

> **A good place to stop the first time.** A queue, a worker that may die, a second run that does no harm,
> and retries with a limit. The next parts are for larger systems.

## When the provider comes back

After ten minutes everything that waited is due at once, and the provider falls over again.

- **Stop calling while nobody answers.** After many failures in a row, send
  nothing for a while. Then try one job, and go on when it works.
- **Limit all workers together,** for example with a [token bucket](token-bucket.md).
- **Do not count these tries.** They were not the job's fault, and good jobs would land in the dead letter
  queue. Let them end by their age: a login code is useless after ten minutes, and an order confirmation is
  still welcome the next day.

## The job that was never queued

The server writes the order to the database, and dies before it puts the mail in the queue.

**Fix:** write the job into a table of the same database, in the same transaction as the order. This table
is called an outbox. Workers take the jobs from it. In Postgres, `SELECT … FOR UPDATE SKIP LOCKED` lets
each worker skip the rows that another one is taking.

## Urgent work waits behind bulk work

A login code stands behind a million newsletters, and the person gives up. So put urgent work and bulk
work in separate queues, and let workers look at the urgent one first.

## What to watch

Watch the age of the oldest job. A queue of 100,000 jobs is fine when they are
two seconds old, and a queue of 50 is bad when the oldest has waited for an
hour.

## One order, three services

This is a larger topic, and you can leave it for later. An order takes the stock, charges the card and
books a courier. Three services do this, each with its own database, so no transaction covers them all.

**Fix:** do the steps one after the other, each as a job, and give every step an undo. If no courier is
free, refund the card and put the stock back. This is called a saga.

## In the interview

Say what happens when the worker dies, before you are asked. "The job comes back
after 60 seconds. It may then run twice, so the result has the job's id as a
unique key."
