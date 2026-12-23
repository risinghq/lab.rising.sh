---
title: Hot counters and batched writes
family: counting
summary: Why the like count of a popular post stops at a few hundred updates a second, and how to store the waiting likes together.
---

# Hot counters and batched writes

A post shows how many people like it. Each like must be stored once per person,
and the front page must show the total. The two obvious ways to do it both fail
when one post is popular.

## Count when you read

Store one row for each like, and count the rows when someone opens the page:

```sql
SELECT count(*) FROM likes WHERE post_id = 42;
```

Writes are cheap, because two likes never change the same row. Reads get slower
as the post gets popular. With 50,000 likes, the database walks 50,000 index
entries on every view. The query is fast on the day you launch and slow on the
day a post does well.

## Add one to a counter

Keep the total on the post, and change it in the transaction that stores the
like:

```sql
BEGIN;
INSERT INTO likes (post_id, person_id) VALUES (42, 7) ON CONFLICT DO NOTHING;
UPDATE posts SET likes = likes + 1 WHERE id = 42;  -- only if a row was inserted
COMMIT;
```

Now reads are cheap. But the update locks the post's row, and the lock lasts
until the commit is on disk. The likes of one post wait in line, one disk write
each.

```mermaid
sequenceDiagram
  participant A as Like from Ana
  participant P as Row of post 42
  participant B as Like from Ben
  A->>P: lock, add 1
  B->>P: wait for the lock
  Note over A,P: the commit waits for the disk
  A->>P: release
  P-->>B: lock, add 1
```

In our test one post took about 700 likes a second this way. More servers do
not help, because they all wait for the same row.

## Store the waiting likes together

Let one transaction carry every like that is waiting. While it commits, new
likes gather, and the next transaction takes all of them:

```mermaid
flowchart LR
  L1[Like] --> Q[Likes waiting in the server]
  L2[Like] --> Q
  L3[Like] --> Q
  Q -->|one transaction at a time| T[Insert all, add the sum to each post]
  T -->|after the commit| OK[204 to every caller]
```

The row is locked once per batch instead of once per like. There is no timer to
tune. A quiet server sends each like at once, and a busy one sends larger
batches.

We measured the three ways with a thousand people liking at once. The numbers
are likes a second:

| Method | One post | Twenty posts |
| --- | --- | --- |
| Store the like, count later | about 19,600 | about 20,400 |
| Add one, one transaction each | about 700 | about 5,700 |
| Waiting likes together | about 70,600 | about 61,600 |

Nobody gets an answer before their like is on disk, so a crash loses no like
that was confirmed.


> **A good place to stop the first time.** One transaction carries all the likes that wait. That is
> enough for most sites. The next parts are for the person who builds it, and for when it is not enough.

## Three details when you build it

- **Count the rows that were inserted**, not the likes that arrived. A second
  like from the same person inserts nothing and must add nothing.
- **Lock posts in one order**, such as by id. Two servers that lock the same
  posts in different orders can each wait for the other, which is a deadlock.
- **A batch fails as a whole.** Check each like before it joins, so one bad like
  does not fail the others.

## When one batch is not enough

Batching works inside one process, so a hundred processes still make a hundred
transactions wait for the same row. Two more steps exist:

- **Split the counter.** Keep the total in 16 rows, add to one at random, and
  sum them when you read. Each row has its own lock.
- **Count later.** Put the likes on a queue, and let one worker add the totals.
  The total is then a little old, and the queue must not lose a like.

Choose them when a measurement says that the row is still the limit.

## In the interview

Name the lock before the interviewer does. "Every like of the top post updates
one row, and the lock lasts until the commit is on disk, so I expect hundreds a
second. I store the waiting likes in one transaction."
