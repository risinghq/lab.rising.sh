---
name: system-design
description:
  Design a backend system the way a senior engineer presents it, from
  requirements with numbers to request flows and failure deep dives. Use when
  you design a new service or subsystem, answer a system-design question,
  review an architecture, or write a design doc before building.
---

# System design

A design is a set of decisions a reader can check. Each section below ends in
something checkable: a number, a named component, a request path, or a failure
and its fix. Work the sections in order; a later section may only use what an
earlier one established.

## 1. Functional requirements

List what a user can do, as three to five sentences of the form "a `who` can
`action`". Keep the core only. Name what is out of scope, so no later section
spends effort on it.

**Complete when:** every requirement names its user and its action, and the
out-of-scope list exists.

## 2. Non-functional requirements

Give each quality a number and say what it protects:

- Latency the system adds, at a percentile: "under 5 ms at p99".
- Scale: peak requests a second, number of users or keys, data size.
- Consistency: what must hold across all nodes, and what may lag.
- Availability: what happens to users when a dependency fails.

Take the scale from the problem's own figures. A smaller number that is easier
to reason about sizes the wrong system: a waiting room built for 50,000 fans
is not the one 2 million need.

Do the arithmetic now. Peak rate times bytes per item gives memory; peak rate
divided by one node's capacity gives node count. When the scale is a number of
people, turn it into requests a second first: people online divided by the
seconds between their requests. Then divide the cores you have by that rate.
The result is the CPU each request may use, and it shows which design cannot
work before you draw it. A number you do not compute here becomes a guess in a
deep dive.

**Complete when:** each quality has a number, and memory and node counts are
computed from the scale figures.

## 3. Core entities

Name every thing the system stores or passes around, and who owns it. Include
the configuration entities, not only the hot-path ones: the customer, the
plan, the override, the audit record. A missing entity shows up later as a
requirement with nowhere to live.

Keep an attempt apart from what it produces. An order is the attempt to buy
and can fail or expire; a ticket is what the fan owns afterwards and outlives
the order.

**Complete when:** every functional requirement can be stated using only
these entities.

## 4. API

For each endpoint give the method, the path, the inputs and the outputs:

- Where the caller's identity comes from on the request, such as
  `Authorization: Bearer <key>`. Every check depends on it.
- Paths name resources, with identifiers as path parameters:
  `PUT /admin/keys/{key}/limit`.
- Methods match the operation: GET reads, PUT sets, DELETE removes.
- Each response's status codes and body: 200 with the new value, 204 for a
  delete, the error codes and what the client does with each.
- An `Idempotency-Key` in the request of every write a client may retry that
  has an outside effect, such as a charge. A retry with the same key returns
  the first result.

Include the internal interfaces too, such as what a middleware takes and
returns.

**Complete when:** a client could be written from this section alone.

## 5. High-level design, one requirement at a time

Take each functional requirement and walk it as a request: who starts it,
where it arrives, which components it passes through in order, and what is
read or written where. Add only the components that requirement needs. The
diagram grows one requirement at a time, and each component has a reason to
exist.

For every piece of state you add, say three things:

- Where it lives and who writes it.
- How readers learn it changed: a push such as pub/sub, a TTL, or both.
- When it goes away. Give it an expiry, or the store grows forever.

Some state is a grant: a hold on a seat, a payment in flight, a pass through
a waiting room. One holder gets something scarce until an event ends it. For
each grant, name who ends it and on which events: success, failure, expiry
and the holder walking away. When one holder can have several grants, say
which one an event ends. A grant ended on the happy path only leaks; a grant
ended for the wrong holder takes something a live request still needs.

**Complete when:** every requirement has a walked request path, every store
has an owner, a freshness rule and an expiry, and every grant has its ending
events.

## 6. Deep dives: what breaks first

Pick the two or three scenarios that threaten the non-functional
requirements. For each one:

1. State the scenario with numbers: "200 requests in 20 ms across 30 servers,
   limit 100".
2. Say what breaks first and why, mechanically: "each server reads the count,
   sees room and writes it back, so concurrent reads see the same old count".
3. Change the design to fix it, and say what the fix costs.

Four scenarios recur in almost every system:

- **Concurrency.** Two writers race on shared state. Make the read and the
  write one atomic step in the store that owns the state, and route all of a
  key's writes to one shard.
- **Dependency outage.** A store stops answering. Make it fail fast first: a
  timeout inside the latency budget and a circuit breaker, so no request
  waits on a dead dependency. Then choose fail open or fail closed, and say
  what the choice risks. Then make the outage rarer and shorter: a replica or
  standby that takes over. All three, not one.
- **Hot spots.** One key, user or shard takes a disproportionate share. Say
  how its load is kept from the rest. A hot row is a limit on writes too: its
  lock lasts until the commit is on disk, so its updates wait in line. Put the
  waiting ones in one transaction.
- **An outside call with a side effect.** A charge times out, is retried, or
  is confirmed twice or late. Record the intent and its key before the call,
  pass a stable key to the outside system, and reconcile calls that never
  answered. One result can be confirmed under two names, so the write that
  applies it must check that it was not applied before.

**Complete when:** each deep dive names the first thing that breaks, the
mechanism, the fix and its cost.

## 7. Claims and measurement

End the design with claims a measurement can settle, each with a number.
Check every per-node mechanism at fleet scale: a cache, counter or breaker on
each of N nodes does its work N times. A refusal cache that saves "all but
one store call per retry period" saves all but N.

Build the smallest version that runs the claims: the real decision logic, with
the store, clock and network faked. A claim the measurement breaks is the most
useful result; record it next to the original claim.

**Complete when:** each claim has a measured number beside it.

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
- [When a dependency fails](references/concepts/dependency-failure.md): fail
  fast, fail open or closed, and a replica.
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
- [Read-through caching and hot keys](references/concepts/read-through-caching.md):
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

## Interviews, drills and reviews

To interview a person, take a question from
[references/questions/](references/questions) and follow the
[rules for the interviewer](references/interview/rules.md). Show them only the
`brief` and the `scale`, then one step at a time. The rest of the file gives the
answers away: the requirements, each step's points and the example design.

To drill the decisions of one design in ten minutes, take a file from
[references/quizzes/](references/quizzes). There is one for each lesson, and
more for designs without a lesson. Ask one question at a time and show only its
options. After a wrong choice, give that
option's `why` and let the person choose again. A question counts when the first
choice is right.

To practise a design review, take a file from
[references/reviews/](references/reviews). Show the `brief`, the `scale`, every
statement's `text` and the number of faults. Keep `fault`, `fix` and `fine` to
yourself until the person has named as many statements as there are faults. Then
go through all statements and say why each one fails or holds.

To practise alone, work the steps against the clock at
[lab.rising.sh/problems](https://lab.rising.sh/problems/).
