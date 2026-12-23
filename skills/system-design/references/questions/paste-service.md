---
title: Paste service
level: foundation
summary: Keep millions of pasted texts, hand out links nobody can guess, and make an expired or deleted paste go away.
brief: >-
  People paste a text, choose how long it lives, and get a link to share.
  Anyone with the link can read it, and nobody else should find it. A paste
  can end after an hour, a day or a year, or never, and its owner can delete
  it. Design how the texts are stored, named and served.
scale:
  - figure: 2 million
    label: pastes a day
  - figure: 10 KB
    label: the average paste
  - figure: 512 KB
    label: the largest paste
  - figure: An hour to never
    label: how long a paste lives
functional:
  - Store a text and return a link to it.
  - Read a paste by its link.
  - End a paste when its time is up, or when its owner deletes it.
nonFunctional:
  - Nobody can find a paste without its link.
  - An ended paste cannot be read, from the first second. A deleted one is gone within seconds.
  - The service keeps years of pastes, and can be restored from a backup.
outOfScope:
  - Accounts and sign-in.
  - Search across pastes.
  - Editing a paste after it is made.
concepts:
  - capacity-arithmetic
  - large-files
  - unique-ids
  - read-through-caching
lesson: paste-service
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the service must do, in two to four short sentences. Cover what a
      person gets back for a text, what they choose besides the text, and who
      can read it.
    points:
      - id: create-and-link
        required: true
        text: A paste gets a link.
        ask: What does a person get back when they paste a text?
        answer: A link that leads to the text. Whoever has the link can read it.
      - id: lifetime
        required: true
        text: A paste has a lifetime.
        ask: What does the owner choose besides the text?
        answer: How long it lives, from an hour to never. They can also delete it before then.
  - kind: non-functional
    minutes: 4
    prompt: >-
      Give each quality a number where you can. Work out how much text arrives
      in a year. Say what must be true of a link, and how soon an ended paste
      must be gone.
    points:
      - id: size
        required: true
        text: Works out the size.
        ask: How much text arrives in a year?
        answer: >-
          2 million pastes of 10 KB are 20 GB a day, and about 7 TB a year before copies. Text
          compresses. In our build Postgres stored 20.5 GB of pastes in 7.5 GB.
        concept: capacity-arithmetic
      - id: unguessable
        required: true
        text: Links nobody can guess.
        ask: The link is the only lock. What must be true of it?
        answer: It has enough random characters that nobody can try them all. 22 of base 62 give about 2^131 links.
        concept: unique-ids
      - id: gone-at-once
        required: true
        text: Ended means gone.
        ask: A paste ended at eleven. At what time may a reader still see it?
        answer: None. The owner chose the time, so the read must respect it, whenever a cleaning job runs.
  - kind: entities
    minutes: 3
    prompt: >-
      Name what you store about one paste, field by field. Then say where the
      text itself goes, and why.
    points:
      - id: paste-row
        required: true
        text: A small row for each paste.
        ask: What do you store about a paste, apart from its text?
        answer: "Paste: the random id, the owner, when it was made, when it ends, its size, and where its text is."
      - id: body-apart
        required: true
        text: The text kept apart.
        ask: Where does the text itself go?
        answer: In object storage, under the paste's id. The row only points to it.
        concept: large-files
  - kind: api
    minutes: 2
    prompt: >-
      Give the calls the service needs, with the method, the path, what goes in
      and what comes back. Say how each one knows if the caller is allowed.
    points:
      - id: calls
        required: true
        text: Create, read, delete.
        ask: Which calls does the service need?
        answer: >-
          POST /pastes with the text and the lifetime returns the id. GET /p/ID returns the text,
          404 when there is no such paste, or 410 when it has ended. DELETE /p/ID ends it.
        concept: resource-apis
      - id: delete-key
        required: false
        text: Only the owner can delete.
        ask: There are no accounts. How does the service know that the person who deletes is the owner?
        answer: >-
          POST /pastes also returns a secret delete key, and DELETE must send it. Reading needs
          only the link.
  - kind: design
    title: The text in the database row
    minutes: 5
    scenario: >-
      Each paste is one row in Postgres: the id, the owner, the dates, and the
      text in a column next to them.
    prompt: >-
      Say what grows with every paste, and what still works well. Look beyond
      the queries, at what you do with the database each night. Work it out for
      one day and for a year.
    points:
      - id: queries-unharmed
        required: false
        text: Knows the rows stay quick.
        answer: >-
          Postgres moves a long text out of the row into a table of its own. Measured with 2
          million pastes, a look-up of a paste's details took 0.055 ms either way, and the
          pastes of the last hour counted in 62 ms against 55.
      - id: backup-grows
        required: true
        text: Sees the backup grow with the text.
        ask: What grows with every paste, if not the queries?
        answer: >-
          Everything that copies the database. 2 million pastes made it 8.7 GB against 371 MB
          without the text. A dump took 609 s against 12, and a restore 451 s against 9.
      - id: one-day
        required: true
        text: Counts it per day.
        ask: That was one day of pastes. What about a year?
        answer: A year is 365 such days. Every replica, backup and restore carries all of it, and no query searches it.
  - kind: design
    title: The text in object storage
    minutes: 5
    scenario: >-
      The text goes to object storage under the paste's id, and the row keeps
      the dates and the size. A read finds the row, checks it, and serves the
      text through a CDN, a network of servers that keep copies near the readers.
    prompt: >-
      Say what the database holds now, and what that buys you. Then follow a
      read of one paste that is shared everywhere, and say how much of it
      reaches your servers.
    points:
      - id: small-database
        required: true
        text: Keeps the database small.
        ask: What does the database hold now, and what does that buy?
        answer: >-
          Only the rows: 371 MB for 2 million pastes. A dump took 12 s and a restore 9 s, so a
          year of rows, about 135 GB, still restores in about an hour.
        concept: large-files
      - id: cdn
        required: true
        text: Serves texts from a CDN.
        ask: One paste is shared everywhere. What keeps it off your servers?
        answer: >-
          A CDN keeps a copy near the readers. Measured from one city, a first read took a median
          of 513 ms, and a read from the CDN's copy 307 ms.
        concept: read-through-caching
  - kind: deep-dive
    title: Links that count up
    minutes: 4
    prompt: >-
      A first version numbered pastes 1, 2, 3. What can one program do with
      that, and how do you stop it?
    points:
      - id: count-through
        required: true
        text: Sees the bot read everything.
        ask: How long does it take one machine to read every paste?
        answer: >-
          Measured, one machine read 2,426 pastes a second by counting, and would read a day of
          pastes in 741 s. Every unlisted paste is public.
      - id: random-ids
        required: true
        text: Random ids end it.
        ask: What does the bot find with random links?
        answer: >-
          Nothing. With 2 million pastes among 2^131 links, a guess hits with a chance of about 1
          in 10^33. Measured, 4,225 guesses all got 404.
        concept: unique-ids
  - kind: deep-dive
    title: Pastes that end
    minutes: 5
    prompt: >-
      Many pastes end after an hour or a day. A reader must never see one that
      has ended. How do you remove them, and what does removing cost?
    points:
      - id: read-checks
        required: true
        text: The read checks the date.
        ask: Where does the rule that ended pastes are gone live?
        answer: >-
          In the read. It compares the end with now and answers 410. Then a job only frees the
          space, and it can run late. A CDN copy skips the read, so the answer gives it a
          lifetime no longer than the seconds left.
      - id: index-on-end
        required: true
        text: Finds ended pastes by an index.
        ask: How does the job find the pastes that ended?
        answer: >-
          With an index on the end date that holds only pastes that end. Measured,
          finding 193,000 ended pastes among 2 million took 27 ms with the index and 344 ms
          without it.
      - id: delete-cost
        required: false
        text: Knows what a delete costs.
        answer: >-
          Deleting 193,000 ended pastes took 3.4 s with the text in object storage and 24 to
          50 s with the text in the row, because each delete also removes the text's chunks.
          Readers barely noticed. The database does not shrink; Postgres reuses the freed
          pages for new rows.
  - kind: deep-dive
    title: A password in a deleted paste
    minutes: 3
    prompt: >-
      An owner pasted a password by mistake and deletes the paste. The CDN
      still holds a copy. What else must the delete do?
    points:
      - id: purge
        required: true
        text: Purges the CDN copy.
        ask: How do you make the copy go away?
        answer: >-
          The delete asks the CDN to purge the link. Measured, the copy was gone after a median of
          942 ms. Without the purge, all 20 deleted pastes were still served.
        concept: read-through-caching
      - id: short-lifetime
        required: false
        text: Keeps CDN copies short.
        answer: A lifetime of some minutes at the CDN limits the damage when a purge is lost.
---

Each paste is a **small row** in the database and its **text in object
storage**, under a **random id of 22 characters**. A read checks the row's end
date before it serves the text, through a CDN. A delete **purges the CDN**, and
a job frees the space of ended pastes.

```mermaid
flowchart LR
  W[Writer] -->|POST /pastes| S[Paste server]
  S -->|row| D[(Postgres)]
  S -->|text| O[(Object storage)]
  R[Reader] -->|GET /p/ID| C[CDN]
  C -->|miss| S
  S -->|check the row| D
  J[Expiry job] -->|delete ended rows| D
```

## The rows

The row holds the id, the owner, the dates and the size. 2 million pastes take
371 MB. A year of them is about 135 GB, which one Postgres server holds easily.

## The link

The id is 22 random characters of base 62. Nobody can count through the links
or guess one.

## Ending a paste

The read compares the end date with now, so an ended paste answers 410 at once.
The job that deletes rows only frees space.

## Trade-offs

- A paste now lives in two places. A crash between the two writes
  leaves a text with no row, which a job must clean up.
- A CDN copy outlives a delete until it is purged.
- Random ids give no order. A list of a person's pastes needs its own index.
