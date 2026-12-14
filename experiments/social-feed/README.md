---
title: Design a social feed
summary: Lists of posts made when someone writes, with famous people merged in when someone reads.
source: ../../skills/system-design/references/questions/social-feed.md
started: 2026-12-14
status: building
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
