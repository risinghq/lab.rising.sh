---
title: Social feed
summary: A prepared list for every reader, famous people merged in on reading, and an evening when all the lists are gone.
---

# Worked example: a social feed

## The problem

A person opens an app and sees what the people they follow have written, with
the newest first. They scroll until they are bored.

- Scale: 50 million people a day open their feed 8 times each. They write 10
  million posts a day. An average author has 200 followers. The largest has 20
  million.
- Out of scope: an order by taste, pictures and video, comments, advertisements.

Four questions change the design. Ask them, then state the answer you assume:

- **In which order are the posts?** By time. An order by interest is a second
  system, and it takes this list as its input.
- **How late may a post appear?** A few seconds. A feed that misses a post for a
  minute is fine. A post that was accepted and then lost is not.
- **How far back do people scroll?** A few pages. Older posts may take longer.
- **How many accounts may one person follow?** 200 on average, and a few
  thousand at most.

## Functional requirements

- An author writes a post, and can edit or delete it.
- A reader opens the feed and scrolls to older posts.
- A reader follows an account, and can stop.

## Non-functional requirements

- 99 of 100 first pages take under 300 ms (the p99), measured at our servers.
- A post reaches the feeds of its followers within a few seconds, also when a
  famous account posts.
- A post that was accepted is never lost.
- The feed survives the loss of every prepared list.

Arithmetic:

- 400 million feeds a day are about 4,600 a second, and perhaps 15,000 in the evening.
- 10 million posts a day are 116 a second. So people open 40 feeds for each post that somebody
  writes.

## Core entities

```mermaid
erDiagram
  PERSON ||--o{ POST : writes
  PERSON ||--o{ FOLLOW : "follows, is followed"
  PERSON ||--|| FEED_LIST : reads
  POST {
    bigint id PK
    int author
    string text
    boolean deleted
  }
```

- **Post:** who wrote it and the text. The id begins with the time, so a higher
  id is a newer post.
- **Follow:** the follower and the author. One index answers "whom does this
  person follow", and the other "who follows this author".
- **Feed list:** the ids of the newest posts for one reader. It can always be
  built again from the other tables.

## API

- `POST /posts` with `{key, text}` returns `201 {id}`. The app makes the key, so
  the same request sent twice returns the same post.
- `GET /feed?before=ID` returns 20 posts and the id where the next page begins.
  Without `before`, it starts at the newest.
- `PUT /following/{account}` and `DELETE /following/{account}` give the same
  result when they are repeated.
- `PATCH /posts/{id}` and `DELETE /posts/{id}` work only for the author, who
  comes from the session.

A page begins after the last post that the reader saw. "Skip 20" would show a post
twice when a new one arrives in between.

## Design: gather the posts when someone reads

```mermaid
flowchart LR
  A[Author] -->|post| S[Feed servers]
  R[Reader] -->|open| S
  S -->|"newest posts of 200 accounts"| PG[(Postgres: posts, follows)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,PG new
```

Start with the simple one. The server reads whom the person follows, takes the
newest posts of each account through the index on `(author, id)`, and keeps the
newest 20. This is called fan-out on read: the work happens when somebody reads.

It is right, it stores nothing twice, and a post is in every feed at once. For a small app, stop
here.

**What breaks:** each page looks in 200 places, and a page took 2.4 to 2.8 ms in Postgres. Seven
cores answered 2,500 such pages a second. At 5,000, requests came in faster than they left, and half
of them waited over 4 seconds. Our evening has 15,000.

## Design: prepare a list when someone writes

People open 40 feeds for each post. So do the work once, when the post is written: put its id in a
ready list for every follower. This is called fan-out on write.

```mermaid
flowchart LR
  A[Author] -->|post| S[Feed servers]
  S -->|add the id| L[(Redis: one list for each reader)]
  R[Reader] -->|open| S
  S -->|newest 20 ids| L
  classDef new fill:#dbeafe,stroke:#2563eb
  class L new
```

A reader's server now takes the first 20 ids of one list. Our four servers then answered 15,000 pages
a second, and 99 of 100 took about 10 ms or less.

**Cost:** 116 posts a second with 200 followers each are 23,000 ids to write every second. And one
post of the largest account is 20 million by itself. A deep dive below deals with that one.

## Design: copy after the answer

**What is missing:** the author waits while the server writes to every list. If the server dies in
the middle, some followers never get the post.

```mermaid
flowchart LR
  A[Author] -->|post| S[Feed servers]
  S -->|post and copy job| PG[(Postgres: posts, follows, copy jobs)]
  PG -->|jobs| W[Workers]
  W -->|add the id| L[(Redis: one list for each reader)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class W new
```

1. The server stores the post, and beside it a copy job: "this post must reach the followers".
   Both are in one transaction, so no post is without its job. Then it answers the author.
2. A worker takes the job, reads the followers and adds the id to each list.
3. If the worker dies, another one does the job again.

**Cost:** a post reaches the feeds a moment after the author has the answer.

## Design: how long is one list?

Keep 200 ids for each reader. Whoever follows 200 people who each post once in five days gets 40 posts a
day, so that is about five days. Whoever scrolls further gets the older
posts gathered from Postgres, as in the first design.

## Design: which kind of list?

Redis has two that fit. A sorted set keeps its entries in order and refuses
one that is already there. A plain list only adds at an end.

| One reader's list                    | Sorted set | Plain list |
| ------------------------------------ | ---------- | ---------- |
| 200 ids                              | 11.4 KB    | 2.1 KB     |
| Ids added in a second, by one worker | 160,000    | 480,000    |

**Fix:** take the plain list. The 50 million people of one day need 105 GB, and the sorted set five times that.

**Cost:** a plain list may hold an id twice, when a worker died and another one did its job
again. So the server drops doubles when it reads.

## Design: skip people who are away

Many accounts have not opened the app for a month. Writing to their lists is work nobody sees. So the
worker skips them, and their list is built when they return.

## Design: take the texts by id

```mermaid
flowchart LR
  R[Reader] -->|open| S[Feed servers]
  S -->|1. ids| L[(Redis: lists)]
  S -->|2. texts by id| C[(Redis: posts)]
  C -.->|missing| PG[(Postgres)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class C new
```

The list holds only ids. The text of a post is in one place, and 20 texts are one
call to a cache. See [caching reads](../concepts/read-through-caching.md).

- **An edit** changes one row and one cached copy.
- **A deleted post** has no text. The server leaves its id out and takes the next
  one. No list changes.

## Design: follow and unfollow

Both change which posts belong in a list.

- **Unfollow:** the server leaves out the ids of that account when it reads the list.
- **Follow:** the server drops the list, and the next visit builds it again.

> **A good place to stop the first time.** A page is now one list and 20 texts. Try the
> first questions of the [drill](../quizzes/social-feed.md). The deep dives below are about very large accounts, and
> about losing all the lists.

## Deep dive: one post for 20 million people

A singer with 20 million followers posts.

- **What breaks:** the promise of a few seconds. One Redis takes about 500,000 ids a
  second, so the last follower gets the post after 40 seconds. Spread over ten Redis machines it would
  be 4 seconds, but each such post would then fill all ten.
- **Fix:** do not copy the posts of such accounts. Each server keeps the newest
  posts of the famous accounts and renews them every second. A page merges in the
  ones that its reader follows. So a few accounts use fan-out on read, and all others fan-out on
  write.
- **Cost:** every page does more work. With 20 famous accounts, the servers worked over 50% more for
  each page, even with the copy in their own memory.

```mermaid
flowchart LR
  F[Famous account] -->|post| PG[(Postgres: posts)]
  PG -->|"newest posts, once a second"| M[Copy in each server]
  L[(Redis: lists)] -->|ids| S[Merge by id]
  M -->|ids| S
  S --> R[Reader]
  classDef new fill:#dbeafe,stroke:#2563eb
  class M,S new
```

## Deep dive: who is famous?

Work it out from the time you promised. At 500,000 ids a second, 1 million
followers take two seconds. So copy the posts of accounts below 1 million, and merge the rest.

## Deep dive: let small posts pass a big one

An account with 900,000 followers is below the border. Its post is copied, which
takes two seconds. A hundred other people post in each of them.

```mermaid
flowchart LR
  Q["Copy jobs, ordered by turn"] -->|take 20| W[Worker]
  W -->|"next 1,000 followers of each"| L[(Redis: lists)]
  W -->|"not done: note the last follower, go to the end"| Q
  classDef new fill:#dbeafe,stroke:#2563eb
  class Q new
```

- **What breaks:** when all workers are busy with posts of large accounts, a small
  post waits until one of them has finished.
- **Fix:** a worker gives a post to its next 1,000 followers. It then writes the last follower into
  the copy job and puts the job behind the others. A small post is done in
  its first turn.
- **Cost:** one more update in Postgres for each 1,000 followers.

The same note makes a crash cheap. The next worker goes on after the last follower
instead of starting again.

## Deep dive: where is my own post?

The workers are four seconds behind. An author posts, goes back to the feed and
does not see the post. They write it again.

- **What breaks:** the post is safe in Postgres, but its id is not in the author's
  list yet.
- **Fix:** merge the author's own newest posts on every read, like those of a
  famous account. Only the author looks for this post in these seconds.
- **Cost:** one more lookup for each page.

Put an alarm on the age of the oldest copy job. That age is the delay that people
see. We did not build this part.

## Deep dive: every list is gone

Redis restarts with empty memory in the evening. Every reader who comes back has no
list.

- **What breaks:** each page now gathers from 200 accounts, as in the first design.
  Postgres can do two to three thousand a second, and more arrive.
- **Fix:** a limit. Each server builds two lists at once, and lets 50 people wait. Anybody
  else is told to try again soon.
- **Cost:** many people see "try again" until enough lists are back.

```mermaid
flowchart LR
  R[Reader] --> S{List there?}
  S -->|yes| P[Page]
  S -->|no| G{Free place to build?}
  G -->|yes| B[Gather from Postgres, store the list] --> P
  G -->|no, and the line is full| T["503, try again soon"]
  classDef new fill:#dbeafe,stroke:#2563eb
  class G,T new
```

We deleted every list while 5,000 people a second opened their feed. Without the limit, 99 of 100
waited up to six seconds, and at the worst moment more than half got nothing. With it, everyone
had an answer within 0.3 seconds, though for some it was "try again", and the feeds were fast again
sooner.

## Deep dive: make a lost list rare

**What is left:** the limit protects Postgres, but one Postgres needs five hours or more to build 50
million lists.

**Fix:** give each Redis a replica that takes over. Keep the limit anyway, for the day when you change the
format of the lists and have to build them all. See [when a dependency fails](../concepts/dependency-failure.md).

## Deep dive: build a list safely

Two small cases can spoil a list that is being built.

- **A reader follows nobody.** What breaks: their list is empty, which looks like a missing one, so
  the server builds it on every visit. Fix: store a marker at the end of every list.
- **A post arrives during the build.** What breaks: workers add only to lists that exist, so the new
  post is missed. Fix: the build first puts a placeholder there. New posts go in front of it, and
  the older ones behind.

## Other designs that work

- **Only gather.** One Postgres and no lists. Pick it up to about a thousand feeds a
  second. Read copies of Postgres take it further.
- **Only copy.** Pick it when nobody can have more than a million followers, such as
  in an app for companies.
- **Lists in a database on disk.** A store such as Cassandra keeps the lists without
  105 GB of memory, and a restart loses none. Each page waits for a disk now and
  then.

## Say it in a minute

"People open 40 feeds for each post, so I do the work when somebody writes. The
post and a copy job go into Postgres in one transaction. Workers add the id to a
Redis list for each follower, and a page is the first 20 ids plus their texts from
a cache. One Redis takes about half a million ids a second, so a post for a million
people arrives within two seconds. Above that I do not copy. Each server keeps the
newest posts of those few accounts and merges them when it reads. Big posts are
copied in parts, so small ones pass them. The lists can be lost. I build each again
on the next visit, with a fixed number at once, so Postgres survives the evening."

Now close the page and say it yourself.

## Built and measured

We built the feed on Postgres and Redis and measured it on one server with 24
cores. The code, the results and the guesses the numbers proved wrong are in the
[social feed experiment](../../../../experiments/social-feed/).
