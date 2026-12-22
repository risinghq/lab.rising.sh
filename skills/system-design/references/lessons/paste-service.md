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
- Out of scope: accounts, search across pastes, editing a paste.

Four questions change the design. Ask them, then state the answer you assume:

- **How much text is it?** 20 GB a day. Work it out before you pick a store.
- **Who may read a paste?** Whoever has the link. The link is the only lock.
- **When is a paste gone?** At the time its owner chose, to the second.
- **Where are the copies?** In backups, replicas and a CDN, which is a network of
  servers that keep copies near the readers. A delete must reach all of them that
  serve readers.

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

## Core entities

```mermaid
erDiagram
  PASTE ||--|| TEXT : "points to"
  PASTE {
    text id PK "22 random characters"
    bigint owner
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
- **Text:** the bytes, in object storage under the paste's id. They never
  change once written.

## API

- `POST /pastes` with the text and the lifetime returns the id.
- `GET /p/ID` returns the text, 404 when there is no such paste, or 410 when it
  has ended.
- `DELETE /p/ID` ends the paste.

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
| Dump                       | 609 s, 5.5 GB   | 12 s, 77 MB |
| Restore                    | 451 s           | 9 s         |

That was one day of pastes, and the dump was 50 times slower. A year is 365 of
them, in every replica and every backup, and no query searches them. That is
the reason to move the text out.

## Design: the text in object storage

```mermaid
flowchart LR
  W[Writer] -->|POST /pastes| S[Server]
  S -->|row| D[(Postgres)]
  S -->|text| O[(Object storage)]
  R[Reader] -->|GET /p/ID| C[CDN]
  C -->|miss| S
  classDef new fill:#dbeafe,stroke:#2563eb
  class O,C new
```

The text goes to object storage under the paste's id. The row keeps the dates
and the size. A read finds the row, checks the end date, and serves the text.

The database now holds 371 MB for a day of pastes, and restores in 9 s. Object
storage keeps the texts on several machines, and grows without anyone moving
them.

A CDN keeps a copy of each paste near its readers, so a paste that everybody
opens is served once from your servers. We put 20 pastes behind Cloudflare's
CDN and read them from one city:

| Read                     | Median |
| ------------------------ | ------ |
| First read, from storage | 513 ms |
| Next read, from the CDN  | 307 ms |

Check what the CDN keeps on its own. Cloudflare goes by the file extension, so it
cached none of the texts until a cache rule named them. CloudFront keeps an
object for 24 hours unless the server says otherwise.

## Deep dive: links that count up

A first version numbered pastes 1, 2, 3.

- **What breaks:** an unlisted paste is locked only by its link. A program that
  counts reads every paste.
- **Fix:** an id of 22 random characters of base 62, about 2^131 links. See
  [unique ids](../concepts/unique-ids.md).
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
it, with `Cache-Control: s-maxage`: the normal lifetime of a copy or the seconds
left until the end, whichever is smaller.

Does a job that runs every second scan all pastes all day? Not with the index.
Without it, finding the ended pastes read the whole table in 344 ms. With it, a
pass that found nothing took 0.06 to 0.2 ms.

Deleting the rows of 193,000 ended pastes took 3.4 s with the text in object
storage. Its objects must be deleted too, which we did not time. With the text in
the row it took 24 to 50 s.

The database stayed the same size after the delete. Postgres keeps the freed
pages for new rows and gives nothing back to the disk.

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

Now say it yourself in [the practice question](https://lab.rising.sh/practice/paste-service/).

## Built and measured

We built this design and measured it. The code, the results and the guesses the
numbers proved wrong are in the
[paste service experiment](../../../../experiments/paste-service/).
