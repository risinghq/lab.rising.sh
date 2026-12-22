---
title: Design a social feed
summary: Lists of posts made when someone writes, with famous people merged in when someone reads.
source: https://lab.rising.sh/practice/social-feed/
started: 2026-12-14
question: social-feed
status: done
lesson: Before you choose a limit, find out what it protects. Something cheaper may protect it already.
---

## Brief

Our own interview question asks for the home feed of a social network. A person
opens the app and sees the newest posts of the people they follow.

The scale is 50 million people a day who open their feed eight times, 10
million new posts a day, 200 followers for an average person and 20 million for
the largest. The first page must arrive in under 300 ms for 99 of 100 requests,
and a post must reach its followers within a few seconds.

The question, its drill and its concept page gave their capacity figures as
estimates. This experiment builds the design and checks them.

## Design

- Postgres holds the people, who follows whom, and the posts. It is the only
  place that cannot be rebuilt.
- Redis holds one list of post ids for each reader. A worker adds a new post to
  the list of every follower.
- The post and the work of spreading it are written in one transaction, so a
  worker that dies leaves the work for another one.
- A famous person's posts are never spread. Each feed merges them in when it is
  read, from a copy that every server keeps for a second.
- A list that is missing is built from Postgres on the reader's next visit. Only
  a fixed number of builds run at once.
- Post ids grow with time, so a list in the order of its ids is in the order of
  the posts, and a page starts after the last id the reader saw.

The [lesson](../../skills/system-design/references/lessons/social-feed.md) goes
through the design step by step, with diagrams.

## Build

`src/` is the service:

- `schema.sql`, `ids.ts` and `posts.ts`: the tables, the ids, and everything
  that asks Postgres.
- `lists.ts`: one reader's list in Redis, and its three scripts.
- `fan-out.ts`: the worker that spreads a post.
- `famous.ts` and `texts.ts`: the posts merged on reading, and the cached text
  of a post.
- `feed.ts` and `gate.ts`: one page of a feed, and the limit on builds.
- `run-server.ts` and `run-fan-out.ts`: the two processes.

`bun run measure` starts a Postgres and a Redis of its own, creates 200,000
people with 200 follows each, runs every load in `bench/`, and writes
`results.json` and the charts. It needs Linux, Postgres 18 and Redis.

```sh
cd experiments/social-feed
bun run measure
```

## Measurements

The runs used a 24-core server (AMD EPYC 7B13), twice. Eight cores ran the
servers and the workers, seven ran Postgres and Redis, and eight made the load.
Where the two sittings differ, the table gives both.

| Claim in our first text | Measured |
| --- | --- |
| An id in a list takes 8 bytes. | **Wrong.** A sorted set takes 57 bytes an id, and a plain list 10. |
| The workers add 100,000 ids a second. | **Wrong.** One worker adds more than 400,000. Redis is full at 510,000 to 630,000, and two workers reach that. |
| Keep 800 ids for each person. | **More than needed.** 200 ids are the last five days. They take a quarter of the memory. |
| Nobody above 100,000 followers may be spread, or everybody else waits. | **Wrong.** When posts take turns, the others do not wait. The border is a question of work, and can be a million. |
| Gathering a page from 200 accounts is too slow. | **Not slow, but dear.** It takes 2.4 to 2.8 ms. Postgres gives 2,500 pages a second and not 5,000. |
| A lost list is built on the next visit, a fixed number at once. | **Yes.** The limit saves the others from waiting, and the feeds are fast again sooner. |
| A worker that dies loses no post. | **Yes.** 80 workers were killed, and 2,000 feeds had every post once. |

### A plain list holds five times as much as a sorted set

| One Redis | Sorted set | Plain list |
| --- | --- | --- |
| Memory for a list of 200 ids | 11.4 KB | 2.1 KB |
| Ids added in a second | 163,000 | 482,000 and 500,000 |

![Ids added to feed lists in a second, with a sorted set, a plain list, and one to eight workers](charts/ids-a-second.svg)

A sorted set refuses an id that is already there, which looks useful when a
worker runs twice. The reader's server can drop a doubled id from the 20 it
reads, for almost nothing.

### The work for prepared pages does not grow with the readers

| Pages a second | Prepared list: answered, p99 | Gathered: answered, p50 |
| --- | --- | --- |
| 2,500 | all, 2.5 ms | all, 2.4 and 2.8 ms |
| 5,000 | all, 2.7 ms | 90% and 79%, 4.2 and 5.1 s |
| 10,000 | all, 4.2 and 3.9 ms | 35% and 30%, 5.1 s |
| 15,000 | all, 11.6 and 7.7 ms | 17% and 13%, 5.1 s |

A gathered page costs Postgres about 2 ms of work. For prepared pages it works
about 0.45 seconds in each second, with 2,500 pages as with 15,000.

### Without a limit on builds, people wait five seconds for nothing

We deleted every list while 5,000 people a second opened their feed. Anybody who
had no answer after five seconds was counted as given up. The two sittings went
very differently, so here are both.

| After every list is lost | Every build at once | Two builds a server |
| --- | --- | --- |
| People who got their feed in the next 50 seconds | 64% and 100% | 76% and 99% |
| Longest wait of 99 of 100 people | 6.1 and 4.6 s | 0.3 and 0.2 s |
| People who got no answer at all, at the worst moment | 58% and none | none |
| 99 of 100 get a feed within a second again after | 60 and 18 s | 44 and 6 s |

![The wait after every list was lost, in the first sitting: six seconds with every build at once, under a third of a second with two builds a server](charts/all-lists-lost.svg)

We expected the first service to stay down. It did not. In the second sitting
Postgres could build 2,900 lists a second and not 2,300, and that was enough to
answer everybody, late. The limit helps both times. Most people get an answer at
once, also when it is "try again", and the feeds are fast again sooner.

### A post with a million followers need not block the others

Twenty accounts that everybody follows posted at the same second, while 100
normal posts a second went on. Normal posts reached their last follower within
half a second in every order we tried, and most in 0.02 seconds. The large posts
took 4.4 to 4.8 seconds. A worker that takes 1,000 followers of a post and then
the next post is enough. So the reason to merge famous people on reading is the
work that their posts make, not the delay of the others.

The large posts were added at up to 910,000 ids a second, more than the limit in
the table above. Two things differ from that test. A command added a post to
1,000 lists and not to about 200, and the twenty posts went to the same lists in
turn. We measured each one alone, with one Redis thread always busy:

| Ids added in a second | 200 lists a command | 1,000 lists a command |
| --- | --- | --- |
| Every post to other lists | 675,000 and 700,000 | 706,000 and 704,000 |
| Twenty posts to the same lists in turn | 1,128,000 and 1,137,000 | 1,080,000 and 1,102,000 |

The same lists in turn make an id 35 to 40% cheaper for Redis. The size of
the command hardly matters. The likely reason is that the lists of the last post
are still in the cache of the processor. We did not measure that.

Merging is not free. With 20 famous accounts in a feed, a page takes 0.96 ms and
not 0.62, and more than half as much server work again.

### What these numbers do not show

- Postgres, Redis and the servers shared one machine. A real network adds its
  own round trip to each step, often 0.2 to 1 ms.
- The bench has 200,000 people and 10 million posts, all in memory. Fifty million
  people need more than one Redis, and we did not build the split.
- Everybody follows 200 accounts. Real numbers are far less even.
- A copy of each Redis, pictures, and ranking by interest are not built.

## Comparison

There was no outside grading of this design. We compare the build with what our
own question, drill and concept page said before it.

The shape was right: lists made on writing, famous people merged on reading, a
missing list built on the next visit. Three of the figures were not. Two of them
were guesses about Redis that were wrong by a factor of four to seven. The third, the
border for famous people, rested on an argument that a better order of work
removes. The texts now use the measured figures.

## Lesson

Before you choose a limit, find out what it protects. Our border for famous
people protected the other posts from waiting, and taking turns did that for
free. What was left was a limit on work, ten times higher.
