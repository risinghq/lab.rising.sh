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

Arithmetic: 400 million feeds a day are about 4,600 a second, and perhaps 15,000
in the evening. 10 million posts a day are 116 a second. With 200 followers each,
they are 2 billion copies a day, or 23,000 a second. People open 40 feeds for
each post that somebody writes. The average looks easy. The hard number is one
post of the largest account, which is 20 million copies by itself.

## Core entities

```mermaid
erDiagram
  PERSON ||--o{ POST : writes
  PERSON ||--o{ FOLLOW : "follows, is followed"
  POST ||--o| COPY_JOB : "is copied by"
  PERSON ||--|| FEED_LIST : reads
  POST {
    bigint id PK
    int author
    string text
    boolean deleted
  }
  COPY_JOB {
    bigint post_id PK
    int done_to
    bigint turn
  }
```

- **Post:** who wrote it and the text. The id begins with the time, so a higher
  id is a newer post.
- **Follow:** the follower and the author. One index answers "whom does this
  person follow", and the other "who follows this author".
- **Copy job:** a post that some followers do not have yet. `done_to` is the last
  follower who got it.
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
newest 20.

It is right, it stores nothing twice, and a post is in every feed at once. A
page took 2.5 ms in our test. It also took 2 ms of work in Postgres, because each
one looks in 200 places.

Seven cores of Postgres answered 2,500 such pages a second. At 5,000, requests
came in faster than they left, and the middle answer took 4 seconds. Our evening
has 15,000.

Say this number before you leave this design. For a small app it is the right one.

## Design: prepare a list when someone writes

```mermaid
flowchart LR
  A[Author] -->|post| S[Feed servers]
  S -->|post and copy job| PG[(Postgres: posts, follows, copy jobs)]
  PG -->|jobs| W[Workers]
  W -->|add the id| L[(Redis: one list for each reader)]
  R[Reader] -->|open| S
  S -->|newest 20 ids| L
  classDef new fill:#dbeafe,stroke:#2563eb
  class W,L new
```

1. The server writes the post and a copy job in one transaction, then answers.
   A post is then never stored without its job. We killed workers 80 times
   while they copied, and no feed missed a post.
2. A worker takes the job and reads the followers.
3. It adds the id of the post to the list of every follower.
4. A reader's server takes the first 20 ids of one list.

Our four servers answered 15,000 pages a second, with a p99 of about 10 ms.
Postgres worked about half a second in each second, with 2,500 pages as with
15,000. Redis worked 0.04 ms for a page.

Use a plain Redis list. A sorted set looks like the better fit, because it
refuses an id that is already there. It is five times larger and three times
slower to fill.

| One reader's list                   | Sorted set | Plain list |
| ----------------------------------- | ---------- | ---------- |
| 200 ids                             | 11.4 KB    | 2.1 KB     |
| Ids that one Redis adds in a second | 160,000    | 480,000    |

A plain list may hold an id twice, when a worker died in the middle and another
one did its job again. The server sorts the ids and drops the double when it reads.

The worker skips a follower who has been away for a month. Their list is built when
they return.

Keep 200 ids, about five days of posts. They take 105 GB for 50 million readers.
Whoever scrolls further gets the older posts gathered from Postgres, as in the
step before.

> **Common mistake:** counting 8 bytes for an id in Redis. A sorted set takes 57
> bytes for each id and a plain list 10. Measure the structure, not the number.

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
call to a cache. See [read-through caching](../concepts/read-through-caching.md).

- **An edit** changes one row and one cached copy.
- **A deleted post** has no text. The server leaves its id out and takes the next
  one. No list changes.
- **An account that the reader no longer follows** still has ids in the list. The
  server filters them, and they leave the list with time.
- **A newly followed account** has no ids in the list yet. Drop the list, and the
  next visit builds it again.

## Deep dive: one post for 20 million people

A singer with 20 million followers posts. The workers add about 500,000 ids a
second to the lists, so the last follower gets the post after 40 seconds.

More workers do not help for long. One worker added 410,000 ids a second, and
eight added 590,000. Redis is the limit.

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

- **What breaks:** the promise of a few seconds, for the followers of this one
  author.
- **Fix:** do not copy the posts of such accounts. Each server keeps the newest
  posts of the famous accounts and renews them every second. A page merges the
  ones that its reader follows.
- **Cost:** every page does more work. With 20 famous accounts, the middle page
  took 0.96 ms instead of 0.62, and 50% more work in our servers.

Choose the border with the time you promised. At 500,000 ids a second, 1 million
followers take two seconds. So copy the posts of accounts below 1 million. With
four Redis machines the same border takes half a second.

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

- **What breaks:** when all workers are busy with posts of famous people, a small
  post waits until one of them has finished.
- **Fix:** a worker gives a post to its next 1,000 followers. It then writes down
  the last follower and puts the job behind the others. A small post is done in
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

- **What breaks:** each page now gathers from 200 accounts, as in the first design.
  Postgres can do a few thousand a second, and more arrive.
- **Fix:** each server builds two lists at once, and lets 50 people wait. Anybody
  else is told to try again soon.
- **Cost:** until most lists are back, many people see "try again". In our test, with
  200,000 people, that took between 6 and 44 seconds. One Postgres builds two to
  three thousand lists a second, so 50 million lists would take hours. Then copies of
  the lists, or more databases to read from, are worth their price.
- **What the limit buys:** we deleted every list while 5,000 people a second opened
  their feed, and did it twice. Without the limit, 99 of 100 waited up to five or six
  seconds, and in the first run more than half got nothing at the worst moment. With
  it, they had an answer within 0.3 seconds, and for many that answer was "try
  again". The feeds were also fast again sooner:
  after 44 seconds and not 60, and after 6 and not 18.
- **No list is not an empty list.** A new reader who follows nobody has a list with
  only an end marker. Without that marker, the server would build it on every visit.
- **A post can arrive during the build.** The worker adds only to lists that exist,
  so a build first puts a placeholder there. Posts that arrive meanwhile stay in
  front of it, and the older ones go behind.

A replica for each Redis makes this evening rare. Keep the limit anyway, because
the same thing happens when you change the format of the lists. See
[when a dependency fails](../concepts/dependency-failure.md).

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

Now say it yourself in [the practice question](https://lab.rising.sh/problems/social-feed/).

## Built and measured

We built the feed on Postgres and Redis and measured it on one server with 24
cores. The code, the results and the guesses the numbers proved wrong are in the
[social feed experiment](../../../../experiments/social-feed/).
