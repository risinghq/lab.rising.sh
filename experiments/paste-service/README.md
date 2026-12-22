---
title: Paste service
summary: Two million pastes of real code and docs, with the text in the database row or in object storage, a bot that counts through the links, pastes that end, and a deleted paste in a CDN.
source: https://lab.rising.sh/practice/paste-service/
started: 2026-12-16
question: paste-service
status: done
lesson: "Keep the text out of the database row. The queries were no slower with it, but the database grew 23 times larger and its backup took ten minutes instead of twelve seconds. Give each link 22 random characters, check the end date on every read, and purge the CDN when a paste is deleted."
---

## Brief

Our drill on a paste service made claims about how much text a year brings,
where the text should live, why links must not count up, how a paste ends and
what a CDN keeps after a delete. Nobody had tried them. This experiment builds
the service on a day of pastes and measures each claim.

## Design

- A paste is one row: its link, its owner, when it was made, when it ends and
  its size. The text is either in the same row or in object storage, under the
  link.
- A link is 22 characters drawn at random from 62 letters and digits.
- A read checks the end date. A paste past it answers 410, gone, whether or not
  a job has removed it yet.
- A job finds the ended pastes through an index on the end date and deletes
  them.
- Popular texts are served through a CDN. A delete purges the link there.

## Build

`src/` holds the service:

- `id.ts`: the random links, with no letter more likely than another.
- `read.ts`: one read: 404 for a missing paste, 410 for an ended one, the text
  otherwise.
- `server.ts`: the HTTP server, on Bun.
- `schema.sql`: the table.

`bench/` loads the data and runs the tests:

- `corpus.ts`: 64 MB of real code and its documentation, taken from installed
  packages.
- `lab.ts`: one Postgres on eight hardware threads, the servers on eight and
  the load on the rest. It fills two databases with the same pastes, one with
  the text in the row and one without.
- `bot.ts`: one process of a bot that reads links by counting or by guessing.
- `edge.ts`: pastes in an R2 bucket behind Cloudflare's cache, read, deleted
  and purged.
- `runs/`: one file for each test below.

`bun run measure` starts Postgres, fills both databases, runs every test, and
writes `results.json` and the charts. It needs Linux, Postgres 18 and about
40 GB of free disk. `bun run edge` needs a Cloudflare account and a domain on
it. It creates a bucket and removes it at the end.

```sh
cd experiments/paste-service
bun run measure
```

The [lesson](../../skills/system-design/references/lessons/paste-service.md)
goes through the design step by step, with diagrams.

## The data

Nobody publishes a day of pastes. Pastes are mostly code, logs and notes, so
the text comes from 64 MB of source files and documentation in installed
packages. Each paste is a random slice of it.

| Part | Value |
| --- | --- |
| Pastes | 2,000,000, made evenly over the last day |
| Size | Spread like real uploads around a mean of 10 KB, at most 512 KB |
| Owners | 100,000 |
| Text sent | 20.5 GB |
| Lifetime | Half never end. A tenth each end after a year, 30 days, 7 days, a day or an hour. |

The mix of lifetimes is ours. We found no published one.

## Measurements

Every test ran twice on a 24-core server (AMD EPYC 7B13) with Postgres 18.7.
The tables show the first time. The second gave the same sizes and the same
answers. The fills and backups took within 8% of the first times, and the
query medians within 17%. The bots were slower: the counting bot read 1,938
pastes a second, and the guessing bot tried 212 links a second.

| Claim in our first text | Measured |
| --- | --- |
| 2 million pastes of 10 KB make about 7 TB a year. | **Yes.** A day sent 20.5 GB. Postgres compressed it to 7.5 GB, 37%. |
| Text in the row makes the database slow to query. | **Partly.** The queries took the same time. The database was 23 times larger, and its backup took 609 s against 12 s. |
| Links that count up let anyone read every unlisted paste. | **Yes.** One bot read 2,426 pastes a second, the whole day in about 12 minutes. Random links answered 4,225 guesses with 4,225 misses. |
| A job that removes ended pastes every second searches all pastes all day. | **No.** With an index on the end date, a pass that found nothing took 0.06 to 0.2 ms at the median. Without it, finding the ended pastes took 344 ms. |
| The read must check the end date, because the job runs late. | **Yes.** Before any job ran, 1,000 of 1,000 ended pastes answered 410. |
| A CDN keeps a deleted paste, and a purge removes it within seconds. | **Yes.** All 20 deleted pastes were still served. A purge removed each in 942 ms at the median. The CDN cached nothing until a cache rule said so. |

### Text in the row against text in object storage

Both databases hold the same 2 million rows. One also holds the text.

| Part | Text in the row | Text in object storage |
| --- | --- | --- |
| Database on disk | 8.72 GB | 371 MB |
| Of it, text | 7.34 GB | none |
| Filled in | 227 s | 11 s |

![The database size with the text in the row and without](charts/storage.svg)

Postgres compresses a long text and keeps it in a side table, so the rows stay
small. That is why the queries took the same time:

| Query, median of 5,000 | Text in the row | Text in object storage |
| --- | --- | --- |
| A paste's details by link | 0.055 ms | 0.055 ms |
| An owner's latest 20 | 0.071 ms | 0.076 ms |
| A paste's text by link | 0.087 ms | read from storage |
| Count the last hour, a full scan | 62 ms | 55 ms |

The cost is the copy. A backup and a restore read every byte of text:

| Step | Text in the row | Text in object storage |
| --- | --- | --- |
| Backup made | 609 s, 5.5 GB | 12 s, 77 MB |
| Backup restored | 451 s | 8.7 s |

![Seconds to back up and restore each database](charts/restore.svg)

That is one day of pastes. A year is 365 times the text.

### Links that count up

Eight servers answered on eight cores. The bot ran 32 readers in each of eight
processes for 15 s.

| Links | Asked | Answers |
| --- | --- | --- |
| Count up from 1 | 40,502 | 36,386 pastes, 25 MB a second, and 4,116 that had ended |
| 22 random characters | 4,225 | 4,225 not found |

The counting bot would read a whole day of pastes in 741 s. A random link is
one of 2^131. With 2 million pastes stored, a guess finds one about once in
10^33 tries.

The guessing bot asked far fewer times than the counting one. On a 4-core
laptop it tried 22,699 links a second, so that rate says more about the
machine than about the links.

### Pastes that end

When the test ran, 192,986 pastes had ended and nobody had deleted them. The
read compares the end date with now. 1,000 ended pastes answered 410, and
1,000 live ones answered 200.

Then a job deleted the ended pastes, 10,000 at a time, while eight readers kept
reading. It found them through an index on the end date that holds only the
pastes that end:

| Step | Text in the row | Text in object storage |
| --- | --- | --- |
| Index built | 0.8 s, 22 MB | 0.5 s, 22 MB |
| Find the ended pastes, median of 20 | 27 ms | 12.6 ms |
| Delete them, first sitting | 23.5 s, 8,224 a second | 3.35 s, 57,316 a second |
| Delete them, second sitting | 49.7 s, 3,958 a second | 3.4 s, 56,555 a second |
| Read, 99th percentile, before the job | 0.32 ms | 0.24 ms |
| Read, 99th percentile, during the job | 0.33 ms | 0.32 ms |

![Rows deleted a second with the text in the row and without](charts/cleanup.svg)

With the text in the row, a delete also removes the text's chunks in the side
table, so it touched 9.3 million pages against 2 million. Its speed changed
twofold between the sittings. The readers barely noticed the job in either
store.

Without the index, the same search read the whole table and took 344 ms. With
it, a pass that found nothing took 0.06 ms at the median in the first sitting
and 0.2 ms in the second. A job that runs every second costs almost nothing.

The database did not shrink. It held 8.74 GB before the delete and after a
`VACUUM`. Postgres keeps the freed pages for new rows and gives nothing back
to the disk.

### A deleted paste in a CDN

20 pastes of 10 KB went into an R2 bucket behind a Cloudflare domain. A reader
in one city read each until the cache held it, deleted it, read it again,
then purged its link and read until it was gone.

| Step | First sitting | Second sitting |
| --- | --- | --- |
| Cached with no cache rule | 0 of 20 | 0 of 20 |
| First read, from the bucket | 513 ms | 526 ms |
| Read from the cache | 307 ms | 243 ms |
| Served after the delete | 20 of 20 | 20 of 20 |
| Gone after the purge, median | 942 ms | 914 ms |
| Gone after the purge, slowest | 1,130 ms | 1,180 ms |

Cloudflare does not cache a bucket's files until a cache rule names them. With
the rule, a deleted paste stayed readable until the purge, and the purge took
about a second.

### What these numbers do not show

- The second database stores no text, and its fill wrote nothing to object
  storage. Writing 20 GB a day to a bucket has a cost of its own.
- The text is code and documentation, which compresses well. Text that is
  already compressed or random would keep nearly its full 20 GB a day.
- The CDN times come from one city and one Cloudflare site. They depend on the
  distance to both.
- The guessing rate depends on the machine, as above. The odds of a hit do not.
