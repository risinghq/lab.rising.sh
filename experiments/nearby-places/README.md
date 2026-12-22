---
title: Nearby places
summary: Find cafés within 1 km among 200 million places, and see what one machine can answer from memory and from PostGIS.
source: https://lab.rising.sh/practice/nearby-places/
started: 2026-12-12
question: nearby-places
status: done
lesson: Measure one machine before you count machines. Reading the nearest cells first made one machine enough for the peak.
---

## Brief

A city guide app finds places near a person: cafés within 1 km, nearest first. The
[lesson](../../skills/system-design/references/lessons/nearby-places.md) designs it
for 200 million places and 20,000 searches a second, with every answer in under
200 ms at p99.

The lesson was written before anything was built, and its capacity figures were
estimates. This experiment builds the search, loads it with real places, and
checks each figure. It also builds the simpler design, a search inside Postgres
with PostGIS, to see when the extra parts are worth it.

The places are real: the 90 million of [Overture Maps](https://overturemaps.org/),
release 2026-11-18. To reach the size in the brief, a second set adds copies of
them, moved a little, up to about 200 million.

## Design

1. **Postgres holds the places.** It is the only copy that edits write to.
2. **A snapshot holds what a search needs.** It is a set of files with one column
   each: coordinates, id, category and name. Places that share a geohash cell lie
   next to each other.
3. **Every process maps the same files.** Linux keeps one copy in memory, however
   many processes read it.
4. **A search reads cells from the person outwards.** It stops when no unread cell
   can hold a nearer place than the 20th it has.
5. **A follower reads the change stream.** The stream says which places changed. The
   follower then reads what they are now, so a change that arrives twice does no
   harm.
6. **A machine starts from the snapshot.** It reads the files into memory once and
   replays the changes since. It answers searches only after both.

## Build

`src/` is the service:

- `grid.ts` and `geo.ts`: cells, and distances on a sphere.
- `search.ts` and `nearest.ts`: the search, and the nearest places found so far.
- `columns.ts`, `snapshot.ts`, `snapshot-writer.ts` and `take-snapshot.ts`: the
  files, and how they are read, written and filled from Postgres.
- `page-cache.ts`: reads the files into memory before the first search.
- `changes.ts`: the places that changed since the snapshot.
- `follower.ts` and `pgoutput.ts`: the change stream.
- `server.ts`, `searcher.ts` and `main.ts`: the endpoint, one process that answers,
  and the machine that runs several.

We did not build the details page, the endpoints for owners, or Redis. Names are in
the index, so a search needs nothing else.

`bun test` checks the endpoint against a plain scan of every place. `bench/` sends
searches at a fixed rate, whether or not the answers have arrived. It doubles the
rate until a probe fails, then narrows the gap to 5%.

```sh
cd experiments/nearby-places
bun test
bun run measure   # as root, on Linux with Postgres 18, PostGIS and DuckDB
```

## Measurements

The machine has 24 virtual CPUs (AMD EPYC 7B13) and 47 GB of memory: 8 CPUs for
the server, 8 for Postgres and 8 for the load. PostGIS does its work inside
Postgres, so it gets the server's 8 as well. Everything ran twice, each time on a
fresh machine of the same kind. Where the runs differ, the text shows both, as
"run 1 / run 2".

A search has a random place as its centre, moved by up to 500 m. Its radius is
500 m, 1, 2 or 5 km, half of the searches name a category, and each returns 20
places. A rate passes when p99 stays under 200 ms and more than 99% of the
searches get an answer. "90 million" is the real set, and "200 million" is the
real set with the moved copies.

| The lesson said, before the build | Measured |
| --- | --- |
| A place takes about 50 bytes in memory, so 200 million take 10 GB | 42 bytes with its name, which makes 8.4 GB |
| A search within 1 km in Singapore touches at most four cells | Right. One to four |
| One machine serves 2,000 searches a second, so the peak needs 10 | **Wrong.** 36,400 over 200 million places |
| Reading the cells from the person outwards saves most of the work | Right. 4 times more searches a second |
| PostGIS needs many replicas for the peak | Right. 2,181 a second for each 8 CPUs, so ten machines |
| Names come from Redis, 400,000 a second | **Not needed.** They fit in the index |
| The index applies each change once, by its version | **Not needed.** A repeated change does no harm |
| An edit shows in search within a minute | About a second |
| Search goes on when Postgres is down | Right |

### How many searches

![Searches a second that one machine answers, for PostGIS and for the index](charts/searches-per-second.svg)

| Design | Places | Searches a second | p99 | CPU for each search |
| --- | --- | --- | --- | --- |
| PostGIS, sort by distance | 90 million | 707 / 677 | 178 / 178 ms | 9,350 / 9,304 µs |
| PostGIS, in index order | 90 million | 2,181 / 2,181 | 166 / 95 ms | 3,660 / 3,553 µs |
| Index, every cell | 200 million | 8,354 / 8,724 | 159 / 163 ms | 819 / 826 µs |
| Index, nearest first | 200 million | 36,441 / 36,441 | 101 / 87 ms | 197 / 196 µs |
| Index, nearest first | 90 million | 45,255 / 47,259 | 34 / 198 ms | 155 / 153 µs |

The index used about 7 of its 8 CPUs at its best rate, so the CPU is its limit.
Twice the places cost a quarter more CPU for each search.

PostGIS had all of its table and indexes in memory, 17 GB, and read nothing from
the disk. Two ways to write the query differ by three times:

- **Sort by distance** finds every place in the circle, then sorts them. That is
  what `ORDER BY ST_Distance(...)` does.
- **Index order** walks the spatial index from the centre outwards and stops at 20.
  That is what `ORDER BY position <-> center` does.

It is the same idea as reading the nearest cell first, and it is one line of SQL.
Over the same 90 million places, the index still answered 21 times more searches
than the better query.

### Cells

The table shows the mean time of one search within 5 km, with no category, in
microseconds. It compares reading every cell with reading the nearest first.

| Area | Cells of | Every cell | Nearest first |
| --- | --- | --- | --- |
| Central Tokyo | 5 characters | 11,699 | 1,156 |
| | 6 characters | 7,281 | 309 |
| | 7 characters | 7,579 | 1,417 |
| Lower Manhattan | 5 characters | 16,115 | 2,810 |
| | 6 characters | 13,515 | 243 |
| | 7 characters | 14,056 | 1,204 |

These are from run 1. Run 2 differs by a few percent.

Small cells hold few places to throw away, but a circle has many more of them:
10 cells of five characters in central Tokyo, 158 of six and 4,124 of seven. Six
characters, about 1 km wide, were the fastest in every area. With them a search
around central Tokyo reads one cell and 3,975 places instead of 135,102.

Order does not help when a category is rare, because the search never finds 20.
The worst case was a rare category in Manhattan: 1.5 ms, for 166 cells and
255,142 places. With the copies added it took 3.2 / 3.0 ms.

### Nine cells are not enough

A common rule reads the person's own cell and the eight around it. This is the
share of the places inside the circle that the rule misses with five-character
cells:

| Radius | Singapore | Helsinki | Anywhere |
| --- | --- | --- | --- |
| 1 and 2 km | none | none | none |
| 5 km | 0.006% / 0.004% | 8.5% / 8.6% | 2.1% / 2.0% |

Cells are half as wide in Helsinki as in Singapore. With six-character cells the
rule misses 5% / 5% in Singapore at 1 km already, and 84% / 84% at 5 km. The first
20 places were right every time with five characters, so a test that looks only at
the first page does not see this.

### An edit

| | Run 1 | Run 2 |
| --- | --- | --- |
| Visible in search, half of the edits | 997 ms | 999 ms |
| The slowest of 30 | 1,017 ms | 1,036 ms |
| The slowest of 30, under 5,000 searches a second | 1,026 ms | 1,021 ms |

The follower asks Postgres for changes once a second, and that second is nearly
all of the delay.

We froze Postgres for 10 seconds under 5,000 searches a second. All 150,000
searches got an answer, with p99 under 1 ms. The edit that waited was in search a
second after Postgres came back.

### A machine starts

| | Run 1 | Run 2 |
| --- | --- | --- |
| Snapshot of 90 million places taken from Postgres | 874 s | 883 s |
| Ready, with the files on the disk | 1.1 s | 1.0 s |
| Ready, with the files already in memory | 0.6 s | 0.7 s |
| Ready, after 100,000 missed changes | 1.9 s | 2.2 s |

The snapshot is 3.8 GB, and more than half of it is names. The eight searching
processes share one copy of it.

Our first build did not read the files into memory before it took searches. It
opened in 0.2 s and then read the disk during each search. It served about 120
searches a second, and failed at every higher rate we tried.

### What these numbers do not show

- The server, Postgres and the load shared one machine, so no request crossed a
  real network, and there was no TLS.
- The machine is rented and virtual, and each probe counted 10 seconds. Compare
  the designs with each other, and not with another machine.
- The set of 200 million is made from the real 90 million: each copy lies within
  600 m of its original. Places that are missing from Overture may lie elsewhere.
- PostGIS searched the 90 million only, and its table lay on disk in the order of
  the map. Both help it. We did not try an index that holds the category and the
  position together.
- We took the searches from where places are. Real people gather in fewer spots.
- The PostGIS capacities of each run came from one more fresh machine of the same
  kind. Our first try gave Postgres too little memory for the whole table, so it
  measured the disk.

## Comparison

A reviewer marked our first design, which searched in PostGIS. It praised the scope, the
endpoints and a search that covers the whole circle. It marked down the capacity
figures: "add replicas" did not say how many.

Now there is a number. PostGIS needs ten machines of 8 CPUs for the peak, with none
to spare, and the index needs one. For that the index costs a snapshot, a follower,
and edits that show after a second.

| | PostGIS | Index in memory |
| --- | --- | --- |
| Machines for 20,000 searches a second | 10 | 1 |
| Memory for 90 million places | 17 GB | 3.8 GB |
| An edit shows in search | When it commits | After about a second |
| Parts to run | Postgres | Postgres, snapshots, a follower, the index |

Start with PostGIS and the `<->` order. One machine carried 2,181 searches a second,
which is 188 million a day at a steady rate. Build the index when the peak passes what
a few replicas can do.

## Lesson

1. Measure one machine before you count machines. The lesson guessed 2,000
   searches a second, and the index does 36,400. Ten machines became one, and the
   other two are there for when it fails.
2. Order the work so that you can stop. Reading the nearest cell first answered
   four times more searches, with the same files and the same code for distances.
3. Put what the answer shows next to what the search reads. Names made the index
   almost three times as large, and took Redis and 400,000 reads a second out of
   the design.
4. Test a map far from the equator. Nine cells miss almost nothing in Singapore
   and one place in twelve in Helsinki.
5. Read a mapped file before you call the machine ready. Until then every search
   waits for the disk.
