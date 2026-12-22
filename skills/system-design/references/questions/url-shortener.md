---
title: URL shortener
level: foundation
summary: Give a long address a code of seven characters, and keep the link working when a whole country opens it.
brief: >-
  A city prints posters for its events. The addresses are too long to type, so
  it wants short ones, such as sho.rt/x7Kp2qR. Design the service that makes
  the short address, and that takes each visitor to the right page.
scale:
  - figure: 100M
    label: opens a day, over all links
  - figure: 1B
    label: links kept
  - figure: "100:1"
    label: opens for each new link
functional:
  - Give a long address a short one.
  - Take a visitor from the short address to the long one.
  - Let the owner choose the code, or a day when the link ends.
nonFunctional:
  - A visitor notices no delay. The service answers in under 100 ms.
  - One code leads to one page, always.
  - It keeps a billion links, and no link is lost once it is given out.
  - Links go on working when a part of the service is down.
outOfScope:
  - Counting the visitors.
  - Accounts and passwords.
concepts:
  - unique-ids
  - read-through-caching
  - dependency-failure
  - resource-apis
lesson: url-shortener
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the service must do, in three to five short sentences. Cover what
      the city gives and gets, what a visitor can do, and who needs an account.
    points:
      - id: make-link
        required: true
        text: What the owner gives and gets.
        ask: The city has an address that is too long for a poster. What does it do with your service?
        answer: The owner gives a long address and gets a short one that fits on a poster.
      - id: follow-link
        required: true
        text: What a visitor can do, and who may do it.
        ask: Someone at the bus stop reads the poster. What can they do, and what do they need first?
        answer: A visitor types the short address and arrives at the long one. No account is needed.
      - id: choose-and-end
        required: false
        text: The extras, and where the list stops.
        answer: The owner may choose the code or an end date. Counting visitors is left out, and you say so.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Give each quality a number. Cover how fast a link opens and where you
      measure that, and the opens a second, new links a second and disk you
      need. Then say what must never happen to the codes when many servers make
      links.
    points:
      - id: fast-open
        required: true
        text: A time for an open.
        ask: How fast is fast enough when someone opens a link? Give a number, and say where you measure it.
        answer: Under 100 ms at p99, measured at our servers. The visitor still has to load the real page.
      - id: one-owner
        required: true
        text: A code is never given out twice.
        ask: Many servers make links at the same moment. What must never happen to their codes?
        answer: Twenty servers make links at the same time, and no two links get the same code.
        concept: unique-ids
      - id: opens-and-size
        required: true
        text: Opens a second, new links a second, and the disk they need.
        ask: Turn the daily numbers into a load for each second. How much disk do a billion links need?
        answer: 100 million opens a day are about 1,160 a second, and new links are 12 a second. A billion links of 500 bytes are 500 GB.
      - id: one-busy-link
        required: false
        text: The average hides the hard case.
        answer: One link on television can get 50,000 opens a second. The other links must not slow down.
        concept: read-through-caching
  - kind: entities
    minutes: 2
    prompt: >-
      Read out one stored link, field by field. Check that it covers everything
      the city can ask for.
    points:
      - id: link
        required: true
        text: What is kept for each link.
        ask: Read me one stored link, field by field. Does it cover everything the owner can ask for?
        answer: "Link: code, long address, owner, when it was made and, if set, when it ends."
      - id: code-is-key
        required: false
        text: A chosen code and a made code share one column.
        answer: The code is the primary key, so one rule in the database covers both kinds.
        concept: unique-ids
  - kind: api
    minutes: 5
    prompt: >-
      Give the call that makes a link and the call a browser makes for the short
      address, with what goes in and what comes back. Say how the visitor gets
      to the long address, and what each call answers for each thing that can go
      wrong.
    points:
      - id: make-call
        required: true
        text: The call that makes a link, with its answer.
        ask: The city makes a link. What does it send, and what comes back?
        answer: POST /urls with url, and perhaps alias and expiresAt. It returns 201 with the code and the short address.
        concept: resource-apis
      - id: open-call
        required: true
        text: The call a browser makes when someone types the address.
        ask: A visitor types the short address. What does the browser send, and how does your answer move it to the long one?
        answer: GET /{code} returns 302, with the long address in the Location header.
        concept: resource-apis
      - id: says-why-not
        required: true
        text: A different answer for each thing that can go wrong.
        ask: What can go wrong in each call? How does a program tell one failure from another?
        answer: 400 for an address that is not http or https, 409 for a code that is in use, 404 for an unknown code, 410 for a link that has ended.
        concept: resource-apis
      - id: owner-from-session
        required: false
        text: How the service knows the owner.
        answer: From the session. A name in the request body could be anyone's.
        concept: resource-apis
  - kind: design
    title: Make a link
    minutes: 5
    scenario: >-
      The city shortens the address of its book fair. In the same second, 19
      other servers are making links too.
    prompt: >-
      Say where the seven characters come from, and why no other server makes
      the same ones. Then say what must be done before the city sees its link.
    points:
      - id: code-from-number
        required: true
        text: One place that codes come from.
        ask: Where do the seven characters come from, and how do you know that no other server is making the same ones?
        answer: Each server borrows a block of 1,000 numbers, takes the next one and writes it with 62 characters. Seven of them give 3.5 trillion codes.
        concept: unique-ids
      - id: saved-first
        required: true
        text: The link is saved before the answer.
        ask: Your server crashes just after the city sees its link. What happens to the poster?
        answer: The link is a row in Postgres. The server answers 201 only after the insert, because the poster may be printed a minute later.
      - id: no-order
        required: false
        text: Codes do not count up in public.
        answer: The number is shuffled with a one-to-one function first. Otherwise anyone could type the next code and see the next link.
        concept: unique-ids
  - kind: design
    title: Open a link
    minutes: 5
    scenario: >-
      A visitor at a bus stop types sho.rt/x7Kp2qR from the poster. About 1,160
      other people open a link in the same second.
    prompt: >-
      Follow the open from the browser to the long address. Say where the server
      looks for the code, in order. Then choose the status code, and say what
      you would lose with another one.
    points:
      - id: cache-first
        required: true
        text: Most opens do not reach the database.
        ask: Where does the server look first for the code, and where after that?
        answer: The server asks Redis. If the code is not there, it reads Postgres and keeps the link in Redis for a day.
        concept: read-through-caching
      - id: temporary-redirect
        required: true
        text: The status code, and why that one.
        ask: Which status code does the browser get? If the browser remembers the answer, what do you lose?
        answer: 302, so the browser comes back to us each time. It may keep a 301, and would then miss the end date.
      - id: hit-rate
        required: false
        text: A careful guess of how often the cache helps.
        answer: About three opens in four. Many links are opened once a week, and a day in the cache does not help those.
        concept: read-through-caching
  - kind: design
    title: Chosen codes and end dates
    minutes: 4
    scenario: >-
      The city wants the code bookfair, and the link should end on Sunday at
      midnight. A bookshop asks for bookfair too, in the same moment.
    prompt: >-
      Follow both requests for bookfair, and say what decides who gets it. Then
      say what a visitor sees just after Sunday midnight, also when the link is
      still in the cache.
    points:
      - id: database-decides
        required: true
        text: One of them gets it, without a check beforehand.
        ask: The two requests reach two servers in the same millisecond. Who decides which one gets the code?
        answer: Both servers insert. The primary key accepts one row, and the other owner gets 409. A check before the insert could tell both that the code is free.
        concept: unique-ids
      - id: end-on-each-open
        required: true
        text: The end date is checked on each open.
        ask: The link is in the cache when Sunday ends. What does the next visitor see, and why?
        answer: The date is stored in the cache with the link. Each open compares it with the clock, and answers 410 after the end.
      - id: keep-the-ended
        required: false
        text: An ended link stays in the cache.
        answer: Visitors still come. With the entry in Redis, the 410 costs no read of Postgres.
        concept: read-through-caching
  - kind: deep-dive
    title: The link on television
    minutes: 5
    prompt: >-
      A presenter shows one short address during a final. It gets 50,000 opens a
      second. Redis has ten nodes, and nine of them are idle. What is wrong, and
      what do you change?
    points:
      - id: one-node
        required: true
        text: Says why more nodes do not help.
        ask: You add ten more Redis nodes. What changes for this link?
        answer: A code lives on one node, so every one of these opens goes there.
        concept: read-through-caching
      - id: memory-of-server
        required: true
        text: Answers the busy link before Redis.
        ask: After your change, how many reads a second does Redis get for this code?
        answer: Each of 20 servers keeps the busiest links in its own memory for 5 seconds. Redis then gets 4 reads a second for this code.
        concept: read-through-caching
      - id: price-of-copies
        required: false
        text: Says what the copies cost.
        answer: A changed link may show its old address for 5 seconds more. A link removed for abuse needs a list of blocked codes that every server checks.
  - kind: deep-dive
    title: Two posters, one code
    minutes: 5
    prompt: >-
      A colleague replaces the numbers with seven random characters and no check.
      After two million links, a museum's poster leads to a car dealer. Explain
      it, and make it impossible.
    points:
      - id: chance-of-same
        required: true
        text: Explains why it came so early.
        ask: There are 3.5 trillion possible codes and only two million links. Why did two of them match so soon?
        answer: Every new code can match any older one, so the chance grows with the square of the number of links. At two million links, one match is about as likely as not.
        concept: unique-ids
      - id: cannot-repeat
        required: true
        text: Gives a rule that the code cannot break.
        ask: Your colleague leaves, and someone else changes the code. What still stops two links from sharing an address?
        answer: Blocks of numbers never overlap, so two servers cannot make the same code. The primary key stops everything else, also a code that an owner chose before. The server then takes its next number.
        concept: unique-ids
      - id: lost-numbers
        required: false
        text: Says what happens to a block when its server crashes.
        answer: The rest of its numbers is never used. With 3,500 codes for each link, nobody misses them.
        concept: unique-ids
  - kind: deep-dive
    title: Redis comes back empty
    minutes: 5
    prompt: >-
      In a busy hour people open 20,000 links a second, spread over many codes.
      Redis restarts and holds nothing. Say what happens to Postgres and to new
      links, what your servers do about it, and what a visitor sees.
    points:
      - id: reads-move
        required: true
        text: Sees that Postgres gets the reads.
        ask: Redis is empty. Where do the 20,000 opens a second go?
        answer: Almost all go to Postgres, which normally gets a small part of them. It slows down, requests pile up, and new links fail with it.
        concept: read-through-caching
      - id: cap-the-reads
        required: true
        text: Limits the reads of Postgres.
        ask: What keeps Postgres alive while Redis fills?
        answer: Each server runs only 4 reads of Postgres at once, so 20 servers use 80 of its 100 connections. The busiest links still come from the memory of the servers.
        concept: dependency-failure
      - id: refuse-some
        required: true
        text: Says what the others get.
        ask: What does a visitor over that limit get?
        answer: A 503 that says when to try again. Some visitors wait a moment, and each read that gets through puts a link back in Redis.
        concept: dependency-failure
      - id: short-timeout
        required: false
        text: Gives Redis little time to answer.
        answer: A Redis that hangs is worse than one that is gone. After 5 ms the server stops waiting and goes on.
        concept: dependency-failure
---

**Postgres** holds every link, and its primary key decides who owns a code.
**Redis** answers most opens. The busiest links are also in the memory of each
**URL server**.

```mermaid
flowchart LR
  V[Visitor or owner] --> LB[Load balancer]
  LB --> U[URL servers, ×20:<br/>busiest links in memory]
  U -->|read first| R[(Redis, 1 day)]
  U -->|insert, miss| PG[(Postgres)]
  U -->|borrow 1,000| N[(Number blocks)]
```

## Making a link

The server takes the next number of its block, shuffles it and writes it as seven
characters. It inserts the link, and then answers `201`. A code that the owner
chose goes into the same column. If it is in use, the insert fails and the owner
gets `409`.

## Opening a link

The server looks in its memory, then in Redis, then in Postgres. It compares the
end date with the clock, whichever of them had the link. The answer is `302`, or
`410` after the end.

## The numbers

1,160 opens a second are little for 20 servers. Redis answers about three in
four, which leaves 290 reads a second for Postgres. A billion links need 500 GB
before indexes, and one large server can hold that. The difficult number is
50,000 opens a second for one code, and the memory of the servers is there for
it.

## Trade-offs

- A `302` brings every visitor through us. That costs one request, and it keeps
  end dates and removals working.
- Random codes need no blocks of numbers. They need a second try when the insert
  finds the code in use, which is rare enough to accept.
- Redis can be empty after a restart. Let each server run only a few reads of
  Postgres at once, and refuse the rest for a moment.
