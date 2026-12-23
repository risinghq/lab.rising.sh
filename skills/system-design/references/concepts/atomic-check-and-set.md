---
title: Check and write in one step
family: counting
summary: Two people take the last seat at the same moment, and both succeed. How one step in the database stops it (atomic check-and-set).
---

# Check and write in one step

You read a value, decide something, and write the result. With one user that is correct.
With two at the same moment, both can read the old value, and both decide "yes". This is
called a race.

## The race

An API counts requests in one store that 30 servers share. A key may send 100 requests a minute and has sent 99. Its next two requests reach
two servers in the same millisecond. Server B asks for the count before server A
has stored its new one, so both get 99, and both allow the request. With more
servers, more requests can pass on that one last place.

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Store
  participant B as Server B
  A->>R: GET count
  B->>R: GET count
  R-->>A: 99
  R-->>B: 99
  A->>R: SET count 100
  B->>R: SET count 100
  Note over A,B: Both allowed. Limit 100, yet 101 passed.
```

## The fix: one step in the store

Let the store decide and write in one step, so that nobody gets in between. This is called an atomic
check-and-set. You may already know one form, a condition inside the write:

```sql
UPDATE seats SET buyer = 7 WHERE id = 'F12' AND buyer IS NULL;
```

If one row changed, you got the seat. If none did, someone was first.

**When a row may exist only once,** use a unique index. Insert at once, and the second insert fails.

**When the decision needs several rows,** lock them first with `SELECT … FOR UPDATE`. Everybody else who
wants them waits until you commit.

## When the value is in Redis

`INCR` adds one to a count and returns the new number, in one step. That is enough for the API above: ask for
the new number, and refuse when it is over 100.

For more than one step, Redis runs a small script, and nothing else runs in between. The
[token bucket](token-bucket.md) needs this, because it reads, compares and writes.

If the script uses the time, let it ask Redis for it. The clocks of 30 servers differ.

## One value has one home

The step is safe only if everyone takes it in the same place. When the counts are split
over several Redis machines, all requests for one key must go to the same one. So let the
key decide the machine. See [sharding](sharding.md).

## What it costs

Every check is a trip over the network, about 1 ms within a region. If the store is slow,
the request waits. So say how long a check may take, and stop waiting after that. See
[when a dependency fails](dependency-failure.md).

One very busy key also loads one machine, and more machines do not help it.

## In the interview

Say that the check and the write are one step, and where that step runs. "The
script reads the count and adds one inside Redis, so two servers cannot both
take the last place. Each check costs one round trip, about 1 ms."
