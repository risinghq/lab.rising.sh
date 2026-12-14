---
title: Design a front page for a million users
summary: One server, a million people online, and the like button that stops it long before the traffic does.
---

# Worked example: a front page for a million users

## The problem

A news site shows its 20 newest posts on the front page. People open a post,
read it and like it. The like count shows on both pages.

- Scale: 1 million people online at once. Each opens a page every 25 seconds
  and likes one post in every 15 pages.
- Out of scope: comments, search, a feed chosen for each person, images.

Four questions change the design. Ask them, then state the answer you assume:

- **A million people a day, or at the same moment?** At the same moment. A
  million a day would be a few hundred requests a second.
- **Does everyone see the same front page?** Yes. One copy of it can serve all
  of them.
- **How old may a like count be?** One second. A like itself must not be lost.
- **Do people like old posts or new ones?** New ones. The top post gets more
  than a quarter of all likes.

In the steps below, **Met** marks what our first draft got right, and **Missed**
marks what it left out or the measurements disproved.

## Functional requirements

- A reader opens the front page and sees the 20 newest posts with their likes.
- A reader opens a post.
- A signed-in reader likes a post, and it counts once.
- An editor publishes a post.

## Non-functional requirements

- A page takes under 500 ms at p95 and under 1 second at p99, at peak load.
- Fewer than 1 request in 100 fails.
- A like that was confirmed is on disk.
- Counts are at most 1 second old.
- 1 million connections stay open at once.

Arithmetic: 1 million people ÷ 25 seconds is 40,000 pages a second, half of them
the front page. One like per 15 pages adds 2,667 likes a second, so the total is
about 42,700 requests a second.

Now divide the CPU by it. With 8 cores for the server, each request may use
187 µs. With 8 more for Postgres, each request may use another 187 µs there.
Every decision below is checked against those two budgets. See
[capacity arithmetic](../concepts/capacity-arithmetic.md).

Likes also pile up. A full day at this rate adds 230 million rows, about 14 GB
with their index. Plan to move old ones out of the main table.

> **Met:** the budget came first, and it named the problem. No page that counts
> 50,000 likes fits in 187 µs.

## Core entities

```mermaid
erDiagram
  PERSON ||--o{ POST : writes
  PERSON ||--o{ LIKE : gives
  POST ||--o{ LIKE : receives
  POST {
    int id PK
    string title
    string summary
    string body
    int author_id
    int likes
    timestamp published_at
  }
  LIKE {
    int post_id PK
    int person_id PK
  }
```

- **Post:** what an editor published, and a running total of its likes.
- **Like:** one person and one post. The pair is the primary key, so a second
  like from the same person changes nothing.
- **Person:** the reader or the editor, taken from the session.

The total on the post can be worked out from the likes. It is stored because
pages are read 15 times for each like.

## API

- `GET /posts` returns `200` with the 20 newest posts.
- `GET /posts/{id}` returns `200` with the post, or `404`.
- `PUT /posts/{id}/like` returns `204`, or `401` without a session and `404` for
  an unknown post.
- `POST /posts` with `{title, summary, body}` returns `201 {id}`.

The like is a `PUT` because sending it twice leaves the same result. A phone
that lost the answer can send it again.

## Design: one process for each core

```mermaid
flowchart LR
  R[Reader] --> S[Server, 8 processes]
  S -->|20 newest posts| P[(Postgres: posts)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,P new
```

1. The server reads the 20 newest posts by id, with the likes of each.
2. It writes the page, compresses it and sends it.

One process of a JavaScript server uses one core, so eight of them share the
port. Each keeps a few Postgres connections open.

Compression is not optional. gzip cuts the front page from 6.0 KB to 2.2 KB.
Over both pages that saves about 100 MB a second for a million people.

## Design: the like and the total change together

```mermaid
flowchart LR
  R[Reader] --> S[Server, 8 processes]
  S -->|insert like, add to total| P[(Postgres: posts, likes)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class P new
```

1. The server checks the session and takes the person from it.
2. One transaction inserts the like and adds one to the post's total. If the
   like already exists, it adds nothing.
3. The server answers 204 after the commit, so a confirmed like is on disk.

The button changes colour at once, before the answer arrives. The count that
others see follows within a second.

## Design: a new post is one insert

The editor's post is one insert. The front page orders by id, so the new post
is first the next time the page is read. Nothing else has to change.

## Deep dive: store the total, do not count

The first draft stored only the likes, and counted them for every page. It is
the simplest design and it is always exact.

- **What breaks:** a popular post has 50,000 likes, and the front page shows 20
  of them. One front page makes Postgres walk a million index entries. We
  measured 57 ms of Postgres CPU for an average request. Eight cores carried
  3,000 people.
- **Fix:** keep the total on the post and change it with each like.
- **Cost:** the total is a second copy of a fact. Only the transaction that
  stores the like may change it.

A test with new, empty posts hides this. With 4 likes on each post, the same
code carried 50 times more people. Test with the data you will have after a good
week.

> **Met:** we expected 6,000 people from this version, and it carried 3,000. With
> the total on the post, the same server carried about 440,000.
>
> **Missed:** we expected 30,000 requests a second on new posts, and measured
> 6,400. Counting is not free even when there is little to count.

## Deep dive: write likes in groups

A post takes off, and more than a quarter of all likes go to it. That is about
750 likes a second on one row.

```mermaid
sequenceDiagram
  participant A as Like 1
  participant P as Row of the top post
  participant B as Like 2
  A->>P: lock, add 1
  B->>P: wait
  Note over A,P: the commit waits for the disk
  A->>P: release
  P-->>B: lock, add 1
```

- **What breaks:** each like holds the post's row until its commit is on disk.
  One post took about 700 likes a second in our test, which is not enough. The
  likes that wait also hold database connections, so pages wait too. Near 19,000
  requests a second p99 was under 10 ms, and 4% more load made it 3 seconds.
- **Fix:** each process sends one transaction at a time. The likes that arrive
  meanwhile wait, and go together in the next one. The row is locked once for
  the whole group.
- **Cost:** a like waits for the group before it. If the transaction fails, all
  its likes fail.

One post then took 70,000 likes a second, and the server carried about 770,000
people instead of 440,000.

> **Missed:** we expected the server's CPU to be the next limit, and planned a
> faster gzip for it. The limit was the CPU of Postgres. Faster gzip saved a fifth
> of the server's CPU and carried almost nobody extra.

See [hot counters](../concepts/hot-counters.md) for the details that make a batch
safe.

## Deep dive: keep the finished page for a second

After those two fixes the server carries about 770,000 people, and Postgres spends
about 200 µs on each request. The budget is 187. Nearly all of that work reads the
same 20 posts again.

```mermaid
flowchart LR
  R[42,700 requests/s] --> S[Server, 8 processes]
  S --> K[Pages kept for 1 s, already compressed]
  K -->|1 read a second per page and process| P[(Postgres)]
  S -->|likes, in groups| P
  classDef new fill:#dbeafe,stroke:#2563eb
  class K new
```

- **What breaks:** every reader gets the same page, and the server reads,
  writes and compresses it again for each one.
- **Fix:** each process keeps the finished, compressed page for 1 second. When
  it gets too old, one request reads the new one and the others wait for it.
- **Cost:** a count can be 1 second old, and so can the list of posts.

Postgres went from about 200 µs a request to 5, and the server from about 190 to 24.
The same machine passed 245,000 requests a second, almost six times what a
million people send.

> **Met:** we expected 200,000 requests a second.

Do not skip the earlier steps because this one is so large. The cache hides the
cost of a page, and it does nothing for likes. A million people still send the
top post 741 likes a second, and without groups it takes about 700.

## Deep dive: raise the limits on connections

People keep their connection open between pages. At any moment most of the
million send nothing.

- **What breaks:** limits that have nothing to do with CPU. Each connection
  needs an open file, an entry in the firewall's table and memory.
- **Fix:** raise the open-file limit, size the connection table for the number
  of people, and reserve the memory.
- **Cost:** about 4 GB for a million connections, nearly all of it in the kernel.

We opened a million connections and sent the traffic of a million people for five
minutes. The p99 was under 60 ms, about the same as with a thousand connections, and
the server used 2 of its 8 cores. No request failed.

Check the limits before the launch, with real connections. Our own test machine
stopped at 262,144 connections because its firewall table was full. Nothing in
the server's log said so.

## Deep dive: run two servers

One server can carry the load. It should not carry it alone.

- **What breaks:** a restart closes a million connections, and every client
  connects again in the same few seconds. If Postgres stops, pages that were
  kept can still be shown, and likes fail.
- **Fix:** run two servers behind a load balancer, each able to carry
  everything. Give Postgres a standby that takes over. Clients wait a random few
  seconds before they connect again.
- **Cost:** twice the machines, mostly idle.

We did not build or measure this part.

## Other designs that work

- **A CDN in front.** Let it keep both pages for 1 second. Most page requests
  then never reach the server, which is left with the likes. It is the cheapest
  next step, and it works because the page is the same for everyone.
- **Count later.** Put likes on a queue and let one worker add them up. Pick it
  when likes outgrow one Postgres, and accept a count that is a few seconds old.
- **SQLite on the server's own disk.** One process on one CPU passed 58,700
  requests a second with kept pages, which is more than a million people send.
  Pick it when one machine is enough and a short outage is acceptable.
- **A faster language or framework.** It lowers the CPU of each request. In the
  million users challenge, six common frameworks with the same design carried
  213,000 to 665,000 people. That is worth having after the design is right.

## Say it in a minute

"A million people online at one page every 25 seconds is about 43,000 requests a
second. On 8 cores that is 187 µs each. The front page is the same for everyone
and may be a second old, so each process keeps the compressed page for one
second, and Postgres sees a few reads. Likes are the hard part. 2,700 a second
is easy, but a quarter go to one post, and each would lock that row until its
commit is on disk. I keep a total on the post and store the waiting likes in one
transaction, so a confirmed like is always on disk. One server carries this, and
I run two so one can fail. Then I check the limits that are not CPU: open files,
the firewall's table and 4 KB of memory for each connection."

## How this lesson was made

We wrote a first draft with predictions, then built each version and measured
it. The **Met** and **Missed** notes compare the two. The code and the results are in the
[front page experiment](../../../../experiments/front-page/).

The idea comes from two open challenges by arjaythedev, the
[million users challenge](https://github.com/arjaythedev/million-users-challenge)
and the
[twelve dollar server challenge](https://github.com/arjaythedev/twelve-dollar-server-challenge).
They ask how many people one server can carry. We ask which part of the design
decides it.
