---
title: Atomic check-and-set
family: counting
summary: Why shared counters let extra requests through, and how one atomic step on one shard fixes it.
---

# Atomic check-and-set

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

## The fix: one step in the store that owns the state

Let the store decide and write in one step, so that nobody gets in between. You already
know one way, a condition inside the write:

```sql
UPDATE seats SET buyer = 7 WHERE id = 'F12' AND buyer IS NULL;
```

If one row changed, you got the seat. If none did, someone was first. Which form to take
depends on the decision:

| The decision | One step for it |
| --- | --- |
| Is this one row still in the state I expect? | The condition in the `UPDATE` |
| May this row exist only once? | A unique index, and an insert that can fail |
| Does it need several rows or some code? | `SELECT … FOR UPDATE`, which makes the others wait until you commit |
| Is it a count in Redis? | `INCR`, which adds one and returns the new number |
| Does Redis need several steps? | A script, which Redis runs with nothing else in between |

A limiter that lets tokens flow back needs the last one. Its script reads, compares and
takes a token:

```mermaid
sequenceDiagram
  participant A as Server A
  participant R as Redis shard for sk_42
  participant B as Server B
  A->>R: EVAL take(sk_42)
  B->>R: EVAL take(sk_42)
  R-->>A: allowed, 0 left
  R-->>B: refused, retry in 0.6 s
```

If the step uses the time, take it from the store. The clocks of 30 servers differ.

## With several stores, one value has one home

The step is safe only if everyone takes it in the same place. When the counts are split
over several Redis machines, all requests for one key must go to the same one. So let the
key decide the machine. See [sharding](sharding.md).

The price is that one very busy key loads one machine, and more machines do not help it.

## What it costs

Every check is a trip over the network, about 1 ms within a region. If the store is slow,
the request waits. So say how long a check may take, and stop waiting after that. See
[when a dependency fails](dependency-failure.md).

Counting on each server and adding up later avoids the trip. In the meantime, 30 servers
can each allow the full limit.

## In the interview

Say that the check and the write are one step, and where that step runs. "The
script reads the count and adds one inside Redis, so two servers cannot both
take the last place. I shard by the key of the limit, and each check costs one
round trip, about 1 ms."
