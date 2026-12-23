---
title: Paste service
summary: Keep the rows small and the texts in object storage, hand out links nobody can guess, and make an ended or deleted paste go away at once.
---

# Worked example: paste service

## The problem

People paste a text, choose how long it lives, and get a link to share. Anyone
with the link can read it, and nobody else should find it. A paste can end
after an hour, a day, a year, or never, and its owner can delete it.

- Scale: 2 million pastes a day, 10 KB on average, 512 KB at most.
- Out of scope: accounts and sign-in, search across pastes, editing a paste.

Four questions change the design. Ask them, then state the answer you assume:

- **How much text is it?** 20 GB a day. Work it out before you pick a store.
- **Who may read a paste?** Whoever has the link. Nothing else protects a paste.
- **When is a paste gone?** At the time its owner chose, to the second.
- **How often is one read?** We assume five reads for each paste, so 10 million a day.
  Most pastes are read a few times on the day they are made. A few, such as an error
  log linked from a busy forum, are read by thousands.

To measure it, we filled Postgres with 2 million pastes, a day at this scale.
The texts were real code and its documentation, cut to sizes that average
10 KB.

## Functional requirements

- Store a text and return a link to it.
- Read a paste by its link.
- End a paste when its time is up, or when its owner deletes it.

## Non-functional requirements

- Nobody can find a paste without its link.
- An ended paste cannot be read, from the first second. A deleted one is gone
  within seconds.
- The service keeps years of pastes, and can be restored from a backup.

Arithmetic: 2 million pastes of 10 KB are 20 GB a day. A year is 365 days, so
7.3 TB before copies. That is what people send. Text compresses, and Postgres
stored our 20.5 GB in 7.5 GB, but plan for the number you can defend.

The traffic is small: 2 million writes a day are 23 a second, and 10 million reads are 116.
So this problem is about the size of the data and about who may see it. It is not about
speed.

## Core entities

```mermaid
erDiagram
  PASTE ||--|| TEXT : "points to"
  PASTE {
    text id PK "random"
    text owner "hash of the delete key"
    timestamptz created
    timestamptz expires "null when it never ends"
    int size
  }
  TEXT {
    text key PK "the paste's id"
    bytes body
  }
```

- **Paste:** one small row with the facts a read checks.
- **Text:** the bytes. They never change once written. Where they live is the main
  decision of this design.

## API

- `POST /pastes` with the text and the lifetime returns the id and a secret delete key.
- `GET /p/ID` returns the text, 404 when there is no such paste, or 410 when it
  has ended.
- `DELETE /p/ID` with the delete key ends the paste. There are no accounts, so whoever
  has the key is the owner. A browser can use one key for all its pastes.

## Design: the text in the database row

```mermaid
flowchart LR
  W[Writer] -->|POST /pastes| S[Server]
  R[Reader] -->|GET /p/ID| S
  S -->|"row with the text"| D[(Postgres)]
```

Each paste is one row, and the text is a column next to the dates. It is the
simplest thing that works, and it works for a long time.

Will the big texts slow down the queries on the dates and the owner? No.
Postgres does not keep a long text in the row itself. It moves it into a table
of its own, so a query that does not ask for the text never reads it. Measured
with 2 million pastes:

| Query                        | Text in the row | Row only |
| ---------------------------- | --------------- | -------- |
| A paste's details, median    | 0.055 ms        | 0.055 ms |
| An owner's last 20, median   | 0.071 ms        | 0.076 ms |
| Count the last hour's pastes | 62 ms           | 55 ms    |

So speed is not the reason to move the text. What grows is everything that
copies the database:

|                            | Text in the row | Row only    |
| -------------------------- | --------------- | ----------- |
| Database size              | 8.7 GB          | 371 MB      |
| Writing the 2 million rows | 227 s           | 11 s        |
| Backup with `pg_dump`      | 609 s, 5.5 GB   | 12 s, 77 MB |
| Restore                    | 451 s           | 9 s         |

That was one day of pastes, and the backup was 50 times slower. A year is 365 of
them, in every replica and every backup, and no query searches them. That is
the reason to move the text out.

## Design: the text in object storage

```mermaid
flowchart LR
  W[Writer] -->|POST /pastes| S[Server]
  R[Reader] -->|GET /p/ID| S
  S -->|text| O[(Object storage)]
  S -->|row| D[(Postgres)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class O new
```

Object storage is a service that keeps whole files, each under a name. Amazon S3 is the
best known. You can store a file, fetch it or delete it by its name, and you cannot search
inside. A paste needs nothing more. The service copies each file to several machines, and
you never run out of disk.

The text goes there under the paste's id. The row keeps the dates and the size. A read
finds the row, checks the end date, and then fetches the text.

The database now holds 371 MB for a day of pastes, and restores in 9 s.

**A write now has two parts, and the server can crash between them.** So the order
matters:

1. Store the text.
2. Insert the row.
3. Answer with the link.

After a crash in the middle there is a text without a row. Nobody has its link, and a
nightly job deletes such texts once they are a day old. In the other order there would be a
row without a text: a link that leads to nothing.

## Design: a CDN for the paste that everybody reads

**What is missing:** a forum links to one paste, and thousands of people open it, from many
countries. Each open reads the row and the text again, although the text never changes.

```mermaid
flowchart LR
  R[Reader] -->|GET /p/ID| C[CDN]
  C -->|not kept here| S[Server]
  S --> D[(Postgres)]
  S --> O[(Object storage)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class C new
```

A CDN is a network of servers in many cities. It keeps a copy of an answer near the
readers and gives it to the next one, so our servers see the first read only. We put 20
pastes behind Cloudflare's CDN and read them from one city:

| Read                     | Median |
| ------------------------ | ------ |
| First read, from storage | 513 ms |
| Next read, from the CDN  | 307 ms |

Both times include the trip from that city to the CDN. A reader who lives closer to one of its
servers waits less.

The price is a second place that holds each text. An ended or deleted paste must stop
there too, and the deep dives below deal with that. A CDN also has rules of its own about
what it keeps, so set them yourself. Ours kept no text at all until we told it to.

> **A good place to stop the first time.** The design now stores a paste, shares it and
> serves a popular one. Close the page and say it aloud. The deep dives below are about
> the links, and about pastes that must go away.

## Deep dive: links that count up

A first version numbered pastes 1, 2, 3.

- **What breaks:** only the link protects a paste. A program that
  counts reads every paste.
- **Fix:** a long random id. Seven characters are enough for the URL shortener, where
  the link is not a secret. Here it is. After a
  year, about one guess in 5,000 would open a paste. We use 22 characters
  of letters and digits. That is as hard to guess as a random key of 128 bits, the usual
  size for a secret. See [unique ids](../concepts/unique-ids.md).
- **Cost:** the ids say nothing about order, and a list of a person's pastes
  needs an index on the owner and the date.

We ran a bot on eight cores that counts, against our server. It read a day of
pastes in 741 s, about 12 minutes. With random links, 2 million pastes sit among
2^131, so one guess hits with a chance of about 1 in 10^33.

## Deep dive: pastes that end

Half of our pastes end: after an hour, a day, a week, a month or a year.

- **What breaks:** a job that deletes ended pastes runs late, or fails for a
  day. A reader then sees a paste that should be gone.
- **Fix:** the read compares the end date with now and answers 410. The job
  only frees the space, from an index on the end date that holds only pastes
  that end.
- **Cost:** a row stays on disk after its paste has ended, until the job
  reaches it.

Before any job ran, 1,000 of 1,000 ended pastes answered 410. At our server the
read alone keeps the promise.

A copy in the CDN skips that read. So each answer tells the CDN how long to keep
it, in a header, `Cache-Control: s-maxage=SECONDS`. That is the normal lifetime of a copy or the seconds
left until the end, whichever is smaller.

Does a job that runs every second read all pastes all day? Not with the index.
Without it, finding the ended pastes took 344 ms. With it, a pass that found nothing
took 0.06 to 0.2 ms.

## Deep dive: a password in a deleted paste

An owner pasted a password by mistake and deletes the paste.

- **What breaks:** the CDN still holds a copy, and serves it to anyone with the
  link until the copy's lifetime runs out.
- **Fix:** the delete asks the CDN to purge the link. A CDN lifetime of some
  minutes limits the damage when a purge is lost.
- **Cost:** one more call in every delete, which can fail and needs a retry.

We deleted our 20 pastes from storage and read them again. All 20 were still
served by the CDN. After a purge by link, each was gone after a median of
942 ms, and the slowest after 1.18 s.

## Other designs that work

- **Text in the row, for small pastes.** Keep texts under a few kilobytes in
  the row and put the rest in object storage. Most reads need one call, and the
  database grows by the small texts only.
- **The CDN reads object storage directly.** The CDN asks storage for the text
  and the server is not in the read at all. Then the end date must reach the
  CDN too, as the object's lifetime or a rule at the edge.

## Say it in a minute

"2 million pastes of 10 KB are 20 GB a day, 7 TB a year. I keep a small row in
Postgres for each paste, and the text in object storage under the paste's id.
Measured, a day of pastes made the database 8.7 GB with the text in it and
371 MB without, and the restore 451 s against 9. The id is 22 random characters,
because a bot that counts read a day of pastes in 12 minutes. The read checks the end date and answers 410, so the job that
deletes ended rows can run late. A CDN serves popular pastes. Its copy ends with
the paste, and every delete purges the link, which took about a second."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/paste-service/).

## Built and measured

We built this design and measured it. The code, the results and the guesses the
numbers proved wrong are in the
[paste service experiment](../../../../experiments/paste-service/).
