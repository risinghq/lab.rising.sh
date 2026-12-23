---
title: Copies of a database
family: storage
lesson: payments
summary:
  Keep the data in more than one place, and decide what a reader may see and
  what a crash may lose.
---

# Copies of a database

One database on one machine is gone when the machine is gone. So you keep a
copy. From that moment there are two questions. How old may the copy be, and who
is allowed to write?

## One primary, many replicas

All writes go to one database, the primary. It sends each change to the copies, which are called
replicas. Reads can go to any of them. (Some books say leader and followers.)

```mermaid
flowchart LR
  W[Writes] --> L[Primary]
  L -->|changes| F1[Replica, same city]
  L -->|changes| F2[Replica, far away]
  F1 --> R1[Reads]
  F2 --> R2[Reads]
```

**What breaks:** a replica is a little behind, usually by milliseconds and sometimes by minutes.
Somebody changes their name, the next page reads from a replica, and the old name is back.

Three ways to prevent it:

- Send a person's reads to the primary for some seconds after they write.
- Remember their last write, and read only from a replica that already has it.
- Read data that must be exact, such as a balance, from the primary.

## Wait for the copy, or not

The primary can answer a write at once, or wait until a replica has it too.

- **At once** (asynchronous). If the primary is lost, the last writes that were not sent yet are lost
  with it.
- **After a replica has it** (synchronous). Nothing is lost if that replica takes over. But each write
  waits for the way there and back, and writes stop while the replica is down.

In one city the wait is about a millisecond. Between Virginia and Frankfurt it is about 90 ms, for every
write. So a common choice is to wait for a replica in the same city, and let the far one be a little
behind. Losing a machine then loses nothing. Losing the whole region can lose some seconds of writes.

**Say it as two numbers.** How much data may be lost is the recovery point. How long you may be down is
the recovery time.

## When the primary stops answering

Is it dead, or is only the network between you broken? A replica cannot tell.

**What breaks:** the replica takes over while the old primary still accepts writes. Now two databases
collect different data. This is called split brain.

**Fix:** ask a majority. With machines in three places, a new primary needs the votes of two. An old
primary that cannot reach a second place must stop accepting writes. Two places are not enough: when the
link between them breaks, neither side has a majority.

**One guard more.** The old primary may only have been frozen, and wake up later. So each primary gets
a number, and every write carries it:

1. Primary 7 freezes. The others vote, and the new one is primary 8.
2. Primary 7 wakes up and sends a write with its 7. The storage has already seen an 8, so it refuses.

## A copy is not a backup

Replicas repeat every change, usually within a second, and that includes the
`DELETE` without a `WHERE`. A backup lets you return to a moment before the
mistake. Restore one regularly, because only that shows that it works.

> **A good place to stop the first time.** One primary, a replica nearby, a majority that decides, and a
> backup. The last part is for a service that writes in several regions.

## Write in every region

People in Tokyo want a fast write too. There are three answers:

- **Give each person a home region.** All their writes go there. It works when
  people mostly change their own data.
- **Let every region write, and merge later.** Two regions can then change the same thing.
  "The latest clock wins" throws one change away without telling anybody. That may be fine for a profile
  picture, and never for a balance. A [CRDT](crdts.md) merges without loss, for some kinds of data.
- **Ask a majority of regions for each write.** Two changes never conflict,
  and each write waits for the distance.

## When the link between regions breaks

A region that cannot reach the other can refuse the write, or accept it and disagree with
the other. It cannot do both. This is what the CAP theorem says. Decide it for each kind of data: a shop
can merge carts, and still sell its stock from one region.

## In the interview

Name what may be lost and what may be old. "Profiles may be a second old.
Payments are read from the primary, and a payment is confirmed when a replica in a second building
has it."
