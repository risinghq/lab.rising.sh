---
title: Replicas, regions and failover
family: storage
summary:
  Keep the data in more than one place, and decide what a reader may see and
  what a crash may lose.
---

# Replicas, regions and failover

One database on one machine is gone when the machine is gone. So you keep a
copy. From that moment there are two questions. How old may the copy be, and who
is allowed to write?

## One leader, many followers

All writes go to the leader. It sends each change to the followers. Reads can go
to any of them.

```mermaid
flowchart LR
  W[Writes] --> L[Leader]
  L -->|changes| F1[Follower, same city]
  L -->|changes| F2[Follower, far away]
  F1 --> R1[Reads]
  F2 --> R2[Reads]
```

A follower is a little behind, usually by milliseconds and sometimes by minutes.
A person changes their name, the next page reads from a follower, and the old
name is back. This is eventual consistency: when the writes stop, all copies end
the same, and until then a read may be old. Three ways to prevent it:

- Send a person's reads to the leader for some seconds after they write.
- Remember the position of their last write, and read only from a follower that
  has reached it.
- Keep data that must be exact, such as a balance, on the leader.

## Wait for the copy, or not

|              | The leader answers              | When the leader is lost                                                    |
| ------------ | ------------------------------- | -------------------------------------------------------------------------- |
| Asynchronous | at once                         | writes that were not yet sent are lost                                     |
| Synchronous  | after a follower has the change | nothing, if that follower becomes the leader; writes wait while it is down |

Waiting costs the way to the follower and back. In one city that is about a
millisecond. Between Virginia and Frankfurt it is about 90 ms, for every write.

A common choice is to wait for a follower in the same city and let the far one
lag. The loss of a machine then loses nothing. The loss of a whole region can
lose some seconds of writes.

Say both limits as numbers. The recovery point is how much data you may lose.
The recovery time is how long you may be down.

## Change the leader

The leader stops answering. Is it dead, or is the network between you broken? A
follower cannot tell. If it takes over while the old leader still accepts
writes, two leaders collect different data. This is called split brain.

- **Ask a majority.** This is leader election. With three places, a new leader
  needs the votes of two, which is called a quorum. An old leader that cannot
  reach a second place must stop accepting writes.
- **Number the leaders.** Each new leader gets a higher number, and storage
  refuses writes with an older one.

That is why two places are not enough. With two, neither side can have a
majority when the link breaks.

## Write in every region

Readers in Tokyo want a fast write too. There are three answers:

- **Give each person a home region.** All their writes go there. It works when
  people mostly change their own data.
- **Let every region write, and merge.** Two regions can change the same thing.
  "The latest clock wins" throws one change away without telling anybody. Use it
  for a profile picture, and never for a balance. A [CRDT](crdts.md) merges
  without loss, for data that has such a form.
- **Ask a majority of regions for each write.** Two changes can never conflict,
  and each write waits for the distance.

The CAP theorem is about this choice. When the link between two regions breaks,
a region can refuse the write, or accept it and disagree with the other. It
cannot do both. Decide for each kind of data. A shop can merge carts and still
sell stock from one home region.

## A copy is not a backup

Followers repeat every change, usually within a second, and that includes the
`DELETE` without a `WHERE`. A backup lets you return to a moment before the
mistake. Restore one regularly, because a backup that was never restored is a
guess.

## In the interview

Name what may be lost and what may be old. "Profiles may be a second old.
Payments are read from the leader, and a payment is confirmed when a second zone
has it."
