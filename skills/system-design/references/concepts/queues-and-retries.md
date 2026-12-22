---
title: Queues, retries and work done twice
family: load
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
them, the queue grows until something breaks. So give it a limit. When it is
full, refuse new jobs and tell the sender to slow down. This is called
backpressure.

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

Extending costs a write each time. If 120,000 jobs run and each one reports
every 20 seconds, that is 6,000 writes a second. Let the machine report once for
all its jobs. With 500 jobs on each of 240 machines, 12 writes a second are
enough. When a machine goes silent, all its jobs are free again.

## A table can be the queue

A queue in a second store can disagree with the database. The server writes the
order, dies, and never queues the mail. You could add a sweep, a job that looks
for forgotten orders and queues them. But it cannot tell a forgotten job from
one that waits, so it queues jobs again each time the workers are behind.

So keep the jobs in a table of the same database when its speed is enough. The
order and its job are one transaction. This table is called an outbox. A worker
takes jobs with `SELECT … FOR UPDATE SKIP LOCKED`, which skips the rows that
another worker is taking. An index that holds only the free jobs stays small.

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

## One order, three services

An order takes the stock, charges the card and books a courier. Three services
do this, each with its own database, so no transaction covers them all. A saga
does the steps one after the other, each as a job, and gives every step an undo.
If no courier is free, it refunds the card and puts the stock back.

Other people can see the state in between, so give it a name, such as `placing`.
An undo can fail too, so it is retried like any other job.

## Retry with care

A mail provider is down for a minute. Ten thousand jobs fail and try again at
once, and again, so the provider gets more calls than on a normal day.

- **Wait longer each time**: 1 s, 2 s, 4 s, up to a limit.
- **Add a random part.** Without it, jobs that failed together retry together.
- **Retry only what can succeed.** A timeout may work next time. An invalid
  address never will.
- **Stop calling while nobody answers.** After many failures in a row, send
  nothing for a while. Then try one job, and go on when it works.
- **Limit the rate of all workers together.** The waits spread the jobs out, but
  they do not know how much the provider can take. When it returns, everything
  that waited is due within a short time. A shared limit, such as a
  [token bucket](token-bucket.md), keeps it from falling over again.

## A job that always fails

One job has a file that crashes the worker. It returns to the queue and crashes
the next worker, without end. After five tries, move it to a separate queue, the
dead letter queue. Raise an alarm when something lands there. A person repairs
the cause and sends the jobs back.

Count only the tries that are the job's own fault. If a provider is down for ten
minutes, every job would use up five tries, and good jobs land in that queue.
Let those end by their age instead: a login code is useless after ten minutes,
and an order confirmation is still welcome the next day.

## What to watch

Watch the age of the oldest job. A queue of 100,000 jobs is fine when they are
two seconds old, and a queue of 50 is bad when the oldest has waited for an
hour.

Put urgent work and bulk work in separate queues, and let workers look at the
urgent one first. Otherwise a login code waits behind a million newsletters.

## In the interview

Say what happens when the worker dies, before you are asked. "The job comes back
after 60 seconds. It may then run twice, so the result has the job's id as a
unique key."
