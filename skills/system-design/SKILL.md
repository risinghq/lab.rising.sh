---
name: system-design
description:
  Design a backend system the way a senior engineer presents it, from
  requirements with numbers to request flows and failure deep dives. Use when
  you design a new service or subsystem, answer a system-design question,
  review an architecture, or write a design doc before building.
---

# System design

A design is a set of decisions that somebody else can check. Work through the seven
sections in order, because each one uses what the ones before it settled. The examples
follow one small service, a [URL shortener](references/lessons/url-shortener.md).

One rule holds for all of them: **start with one server and one table, and add a part only
after you have said what fails without it.**

## 1. Functional requirements

Say what people can do, in three to five short sentences. Each one names a person and an
action. Then name what you leave out, so that you spend no time on it later.

> A creator turns a long URL into a short one. A visitor opens the short one and lands on
> the original. Left out: counting the clicks.

**Complete when:** every requirement names its user and its action, and the list of what is
left out exists.

## 2. Non-functional requirements

Say how well it must work, with a number for each quality:

- **Speed:** the time a request may take. Say it for 99 of 100 requests, which is called
  the p99.
- **Size:** requests a second in the busiest hour, the number of users, the data stored.
- **Correctness:** what must never be wrong, and what may be a little late.
- **Failure:** what users get when a part you depend on stops.

Then do the sums, because they decide the design:

> People open 100 million links a day. A day has 86,400 seconds, so that is about 1,160
> opens a second, and we plan for 20,000 in a busy hour. 1 billion links of 500 bytes are
> 500 GB. One database can hold that. The reads are the hard part.

Use the problem's own figures. A smaller number that is easier to work with gives you a
different system. When you know only the number of people online, divide it by the seconds
between their requests. [Capacity arithmetic](references/concepts/capacity-arithmetic.md)
goes on from there to processors and machines.

**Complete when:** each quality has a number, and you have worked out the requests a second
and the size of the data.

## 3. Core entities

Name the things you store, and who owns each. Go through the requirements one by one and
ask which thing holds the answer. That finds the ones people forget, such as a plan, an
exception for one customer, or a record of who changed what.

Keep an attempt apart from its result. An order can fail or expire. The ticket it buys
stays.

> A link has a code, a long URL, an owner and an optional end date.

**Complete when:** you can say every requirement with only these things.

## 4. API

For each request, give the method, the path, what goes in and what comes out:

> `POST /urls` with `{url, expiresAt?}` returns `201 {code, shortUrl}`, or `400` for a bad
> URL. `GET /{code}` returns a `302` to the long URL, or `404`.

Check four things:

- **Who is calling?** Say where that comes from, such as a session or an
  `Authorization` header.
- **Do the paths name things?** `PUT /admin/keys/{key}/limit`, and the method says what
  happens to it.
- **What does the client do with each error?**
- **What if the client sends it twice?** A retry must not charge a card again. Take an
  `Idempotency-Key`, and answer a repeated key with the first result.

If parts inside your system call each other, give those calls the same way.

**Complete when:** somebody could write a client from this section alone.

## 5. High-level design, one requirement at a time

Take the first requirement and follow its request: who sends it, which parts it goes
through, and what is read or written. Draw only those parts. Then take the next
requirement, and add to the same diagram.

> **Open a link:** the browser sends the code, the server reads the row in Postgres, and
> answers with a redirect. In a busy hour that is 20,000 reads a second, many for the same
> links. So now we add a cache.

Every time you store something, say three things:

- **Where it lives,** and who writes it.
- **How readers learn that it changed:** a message, a copy that expires, or both.
- **When it goes away.** Without an answer, the store grows forever.

If you give somebody something scarce for a while, such as a seat, say what ends it:
success, failure, time running out, or a person who walks away. When one person can have
several, say which one ends. See [holds with an expiry](references/concepts/holds-with-expiry.md).

**Complete when:** every requirement has a path through the diagram, and everything stored
has a writer, a way to stay fresh and an end.

## 6. Deep dives: what breaks first

Pick the two or three situations that threaten your numbers most. For each one, say what
happens, what breaks first and why, and then the fix and its cost:

> One link gets 50,000 opens a second. Its copy is on one Redis machine, so that machine
> breaks first, and more machines do not help. Each server keeps the link in memory for a
> few seconds. The cost is that a change arrives a few seconds late.

Four situations come back in almost every system:

- **Two people change the same thing.** Both read the old value, and both think they won.
  Check and write in one step, in the store that owns the value. See
  [atomic check-and-set](references/concepts/atomic-check-and-set.md).
- **Something you depend on goes silent.** Stop waiting after a few milliseconds, and after
  some failures stop asking. Decide what users get meanwhile. Then make the outage shorter,
  with a copy that takes over. An answer needs all three. See
  [when a dependency fails](references/concepts/dependency-failure.md).
- **One key, user or row gets most of the work.** More machines do not help it. Keep its
  copies close to the reader, or [collect its writes](references/concepts/hot-counters.md)
  and store them together.
- **You call another company, and it does not answer.** The card may be charged or not.
  Write down what you are about to do before the call, send the same key each time, and ask
  later about calls that never answered. Two confirmations can come for one result, so check
  that it was not applied before. See
  [idempotent payments](references/concepts/idempotent-payments.md).

**Complete when:** each deep dive names what breaks first, why, the fix and its cost.

## 7. Claims and measurement

End with a few claims that a test could prove wrong, each with a number.

> With twenty servers that each keep a link for 5 seconds, Redis gets about 4 reads a second
> for it, whatever the traffic.

Watch for what each server does on its own. A cache, a counter or a retry on 20 servers
happens 20 times.

If you will build it, build the smallest version that tests the claims first: the real
decisions, with a pretend store, clock and network. A claim that turns out wrong is the most
useful result. Write it down next to the claim.

**Complete when:** each claim has a number, and a measured one beside it once you have
built it.

## Worked lessons

The worked examples run every section on one problem, and each was built and
measured. Read them in this order. Each one builds on what the ones before it
taught, and adds a few ideas of its own. Some end with a link to more deep dives, for
an interviewer who goes past the requirements. Skip those the first time.

### Foundation: one service and one store

- [URL shortener](references/lessons/url-shortener.md): unique short codes and
  far more reads than writes.
- [Paste service](references/lessons/paste-service.md): small rows, texts in
  object storage, and links nobody can guess.
- [Rate limiter](references/lessons/rate-limiter.md): one shared counter,
  checked on every request.

### Intermediate: an index, a cache or a queue decides the design

- [Front page](references/lessons/front-page.md): a million people online on
  one server, and one post that everybody likes.
- [Search suggestions](references/lessons/autocomplete.md): five searches after
  every letter, from lists stored before anyone types.
- [Game leaderboard](references/lessons/leaderboard.md): a player's place a
  second after each match, among 25 million.
- [Nearby places](references/lessons/nearby-places.md): a search by location
  that stays within its latency budget.
- [Social feed](references/lessons/social-feed.md): far more reads than writes,
  and one author with 20 million followers.
- [Notifications](references/lessons/notifications.md): messages that leave
  through companies that are slow, limited and sometimes away.
- [Job scheduler](references/lessons/job-scheduler.md): millions of planned
  jobs that start on time, and finish when a machine dies.
- [Parcel tracking](references/lessons/parcel-tracking.md): scans that arrive
  late and twice, and messages that survive an outage.
- [Web crawler](references/lessons/web-crawler.md): a billion pages a month,
  one request at a time for each site.
- [Chat](references/lessons/chat.md): a message on every phone in half a
  second, and none lost when a connection breaks.
- [Live stream chat](references/lessons/live-chat.md): one stream's chat on
  200,000 screens, and one slow phone that must not grow the server.
- [File sync](references/lessons/file-sync.md): one folder the same on every
  device, sending only the parts an edit changed.

### Advanced: scarce resources, outside systems and many writers

- [Split a database](references/lessons/split-database.md): rows over several
  databases, and a new database added while people write.
- [Payments](references/lessons/payments.md): one charge for each order,
  through a card company that sometimes does not answer.
- [Ticket booking](references/lessons/ticket-booking.md): scarce seats, outside
  payments and a crowd.
- [Hotel booking](references/lessons/hotel-booking.md): a room for every night
  of a stay or none, and searches kept off the database that sells.
- [Ride matching](references/lessons/ride-matching.md): a driver for each rider
  in seconds, and no driver promised twice.
- [Order matching](references/lessons/order-matching.md): one thread for each
  stock's book, and a copy that makes the same trades.
- [Metrics and alarms](references/lessons/metrics.md): numbers from 10,000
  servers, a year of one drawn in a second, and one alarm per fault.
- [Video streaming](references/lessons/video.md): uploads in parts, conversion on many
  machines, and a player that picks each next piece.
- [Collaborative editor](references/lessons/collaborative-editor.md): many
  writers in one document, some of them offline.
- [A shop in several regions](references/lessons/multi-region.md): a shop that loses a
  whole region, and two regions that must not sell the same last unit.

## Concepts

The concepts behind the deep dives, each with diagrams and worked numbers:

- [Capacity arithmetic](references/concepts/capacity-arithmetic.md): from people
  to requests a second to CPU for each request, and the limits that are not CPU.
- [Hot counters and batched writes](references/concepts/hot-counters.md): why one
  popular row stops a write path, and how to store the waiting writes together.
- [Token bucket and window counters](references/concepts/token-bucket.md):
  how a limit counts, and what a burst can do under each scheme.
- [Atomic check-and-set](references/concepts/atomic-check-and-set.md): why a
  shared counter lets extra requests through, and the one-step fix.
- [When a dependency fails](references/concepts/dependency-failure.md): stop
  waiting, decide what users get meanwhile, and make the outage shorter.
- [Per-node caches and invalidation](references/concepts/per-node-caches.md):
  push plus TTL, and multiplying every per-node claim by N.
- [Holds with an expiry](references/concepts/holds-with-expiry.md): reserve a
  scarce item for a while, and keep a slow payment or a late worker from
  selling it twice.
- [Idempotent payments and webhooks](references/concepts/idempotent-payments.md):
  one key from the client to the processor, and what to do when nobody
  answers.
- [Waiting room](references/concepts/waiting-room.md): admit a crowd in a fair
  order at the rate the hold path can take.
- [Unique ids at scale](references/concepts/unique-ids.md): short ids from
  many servers that never collide, without a lock on every request.
- [Caching reads and hot keys](references/concepts/read-through-caching.md):
  a cache that serves most reads, stays fresh, and survives one hot key.
- [Geospatial indexes](references/concepts/geospatial-indexes.md): narrow
  millions of places to a few thousand, with cells that cover the whole circle.
- [Real-time collaboration](references/concepts/real-time-collaboration.md):
  many editors on one document, with a sequencer, transforms or CRDTs.
- [CRDTs](references/concepts/crdts.md): copies that were changed apart and
  merge in any order, what they cost, and when to choose them.
- [Resource APIs](references/concepts/resource-apis.md): paths that name
  things, methods that fit, and status codes, written in minutes.
- [Feeds and fan-out](references/concepts/feed-fan-out.md): copy a post to
  every follower or gather it on read, and the author with millions of them.
- [Sharding](references/concepts/sharding.md): the four steps before it, the
  key that decides which queries stay cheap, and how to add a shard.
- [Queues, retries and work done twice](references/concepts/queues-and-retries.md):
  workers that die, jobs that run twice and jobs that always fail.
- [Replicas, regions and failover](references/concepts/replication.md): copies of
  a database, what a late copy shows, and what a failover can lose.
- [Large files](references/concepts/large-files.md): uploads in parts, object
  storage and delivery through a CDN.
- [Live delivery](references/concepts/live-delivery.md): get a message to a
  person who is connected to one of many servers, or to none.
- [Changes that cannot take everything down](references/concepts/safe-rollouts.md):
  how a change reaches a few machines first, and five outages that show why.

## Practise

To practise alone, answer a question with a time limit, take a drill or find the
faults in a design at [lab.rising.sh/problems](https://lab.rising.sh/problems/).

With an interview in a few days, follow
[the five-day plan](references/plans/five-days.md).

To interview, drill or review another person, follow
[how to run a session](references/interview/sessions.md).
