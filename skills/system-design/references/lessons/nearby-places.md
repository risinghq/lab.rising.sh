---
title: Search for places near a person
summary: List the cafés within 1 km among 200 million places, with cells that cover the circle, crowded city centres, and an index that never misses an edit.
---

# Worked example: a nearby places search

## The problem

A traveller opens a city guide and asks what is close by. They pick a result to
read its address and hours. The businesses write those details themselves and
change them when they move or close.

- Scale: 200 million places. People search 500 million times a day, with 20,000
  searches a second at the busiest hour. Businesses make 100,000 edits a day.
- Radius: usually 500 m to 5 km.
- Out of scope: reviews and ratings, directions, photos.

Four questions change the design. Ask them, then state the answer you assume:

- **Is "near" a straight line or a travel time?** A straight line. Travel time
  needs a road network.
- **In what order do results come back?** Nearest first. Ranking by rating would
  need a different way to stop early.
- **Must the radius be exact?** Yes. A pharmacy at 1,010 m is not within 1 km.
- **How soon must an edit show?** Within a few minutes. We aim for seconds.

In the steps below, **Met** marks what our first answer got right, and
**Missed** marks what it left out.

## Functional requirements

- A person searches for places within a radius of a point, with an optional
  category.
- A person opens a place and sees its details.
- A business owner adds a place and changes it.

> **Met:** a short scope, and each line names who does it.

## Non-functional requirements

- A search answers in under 200 ms at p99.
- The system serves 20,000 searches a second over 200 million places.
- No place inside the circle is missing, unless its edit is seconds old.
- An edit shows in search within a minute.
- Search keeps working when Postgres is down.

Arithmetic: 500 million searches a day is 5,800 a second on average, so the
peak is about 3.5 times that. Edits average 1.2 a second, or one for every
5,000 searches. An index entry holds an id, two coordinates, a category and the
name. That is 42 bytes in our build, so 200 million entries take 8.4 GB. One
machine can hold the whole world in memory.

> **Met:** the numbers show that reads and writes must scale apart.

## Core entities

```mermaid
erDiagram
  OWNER ||--o{ PLACE : manages
  CATEGORY ||--o{ PLACE : describes
  PLACE ||--|| INDEX_ENTRY : "is copied into"
  CELL ||--o{ INDEX_ENTRY : groups
```

- **Place:** the name, address, coordinates, category, status and a version that
  goes up on every edit.
- **Owner:** who may edit the place.
- **Cell:** one square of the map grid.
- **Index entry:** the few fields a search needs. It is a copy and can be
  rebuilt from the places.

## API

- `GET /places/nearby?lat=1.3048&lng=103.8318&radius=1000&category=pharmacy&limit=20`
  returns `200 {places: [{id, name, category, distance}], nextCursor}`.
- `GET /places/{id}` returns the details, or `404`.
- `POST /places` returns `201` with the new place. The owner comes from the
  session.
- `PATCH /places/{id}` returns `200`, `403` when the caller is not the owner, or
  `409` when their version is old.

The search refuses a radius over 5 km and coordinates off the map with `400`.
The cursor says where the last page stopped, as a distance and an id, and which
query it belongs to. A cursor sent with a different centre or category gets `400`.

> **Met:** inputs, outputs and status codes for each endpoint, with the owner
> taken from the session.

## Design: search the cells around a point

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer] --> S[Place service]
  S -->|read cells and names| I[(Location index, ×N)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,I new
```

The index is a map from a grid cell to the places inside it. We use geohash
cells. A search for a pharmacy within 1 km of a point in Singapore runs like this:

1. Draw the square that contains the circle.
2. List the cells in the square that the circle touches. With five-character
   cells, about 4.9 km wide there, that is at most four.
3. Read those cells and keep the pharmacies.
4. Compute the true distance to each one and drop those beyond 1,000 m.
5. Sort by distance, then by id. Take 20 and read their names from the index.

The names are more than half of the index. They are worth it: without them, the
peak would ask another store for 400,000 names a second.

Step 4 is what makes the radius exact. Cells only narrow the candidates. See
[geospatial indexes](../concepts/geospatial-indexes.md).

> **Met:** the search covers the whole circle and orders by exact distance.

## Design: read a place by its id

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer] --> S[Place service]
  S -->|read cells| I[(Location index, ×N)]
  S -->|get place| R[(Redis: details)]
  R -.->|miss| P[(Postgres: places)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class R,P new
```

Details come from Redis by id. A place that is not there comes from Postgres, and
the service keeps it in Redis for 5 minutes, together with its version.

> **Missed:** the first diagram drew this path twice, once for search and once
> for details. One component with two callers is easier to check.

## Design: the index follows the database

```mermaid
flowchart LR
  O[Owner] --> S[Place service]
  S -->|1. write| P[(Postgres)]
  S -->|2. write copy| R[(Redis)]
  P -->|changes| W[Index worker]
  W -->|apply| I[(Index, ×N)]
  W -->|write copy| R
  classDef new fill:#dbeafe,stroke:#2563eb
  class W new
```

The service writes the place to Postgres and raises its version. It puts the new
details in Redis and answers. It does not write the index itself. If it did, a
crash between the two writes would leave a place that never appears in search.

A worker reads Postgres's
[change stream](https://www.postgresql.org/docs/current/logicaldecoding-explanation.html)
and updates every copy of the index. The stream only has to say which place
changed. The worker then reads that place as it is now, and replaces its entry.
After a crash Postgres can send recent changes again, and a repeat does no harm:
the worker reads the same place once more. The index needs no versions, because
one worker does all its writes. Redis has many writers, so it does need them, as
the next step shows.

## Deep dive: refuse the old opening hours

A café changes its closing time from 22:00 to 20:00. The edit is confirmed, and
for the next five minutes people still read 22:00.

```mermaid
sequenceDiagram
  participant A as Server A (a reader)
  participant P as Postgres
  participant R as Redis
  participant B as Server B (the owner)
  A->>R: get café
  R-->>A: not here
  A->>P: read café
  P-->>A: version 7, until 22:00
  B->>P: save version 8, until 20:00
  B->>R: delete the copy
  A->>R: store version 7 for 5 minutes
```

- **What breaks:** the usual rule is to delete the copy after an edit. Here the
  delete finds nothing to delete. Then server A, which read the café before the
  edit, stores the old hours.
- **Fix:** keep the version beside the copy. Redis takes a copy only if the one
  it holds is not newer, and it checks and writes in one short script. Server B
  writes version 8 instead of deleting. When server A arrives with version 7,
  Redis refuses it.
- **If server B stops before it writes to Redis,** the index worker does it. The
  worker reads every changed place anyway, and writes the same copy with the same
  check.
- **Cost:** every write to Redis runs the script, and an edit stores a place that
  perhaps nobody opens. One gap stays. If Redis drops version 8 to free memory
  before server A arrives, it has nothing to compare, and the old hours last up
  to 5 minutes.

We did not build this part. The order of the steps is what shows the fault and
the fix, so draw them in an interview.

## Deep dive: read every cell the circle touches

A person stands 100 m from the edge of a cell. The nearest café is 150 m away,
in the next cell.

```mermaid
flowchart LR
  Q[Circle: centre and radius] --> B[Bounding square]
  B --> L[Every cell the circle touches]
  L --> D[Exact distance to each candidate]
  D --> T[Nearest 20]
  classDef new fill:#dbeafe,stroke:#2563eb
  class B,L new
```

- **What breaks:** reading only the person's own cell misses the café. Reading
  the nine cells around them is the common fix, but it holds only while a cell
  is at least as wide as the radius. Geohash cells narrow away from the
  equator. A five-character cell is 4.9 km wide in Singapore and 2.5 km wide in
  Helsinki, so nine cells there do not cover a 5 km circle. We measured it:
  searches around Helsinki missed 8.5% of the places in the circle. Around
  Singapore they missed 0.006%, so a test there would have passed.
- **Fix:** compute the list of cells from the square instead of assuming nine,
  and skip the corner cells that the circle does not reach. Convert metres to
  degrees at the search's own latitude, and handle a square that crosses the
  180° line.
- **Cost:** the number of cells changes per search. A 5 km search touched 7 to
  12 cells in Singapore and 12 to 16 in Helsinki.

## Deep dive: read the nearest cells first

One 5 km cell in central Tokyo holds 40,000 places. A 5 km search there touches
10 cells, and reads 231,000 places to return 20.

```mermaid
flowchart TB
  A[Sort the cells, nearest first] --> B[Read the next cell]
  B --> C{20 results nearer than<br/>any unread cell?}
  C -->|no| B
  C -->|yes| D[Stop and answer]
  classDef new fill:#dbeafe,stroke:#2563eb
  class A,B,C new
```

- **What breaks:** the time goes to distances for places that will never be
  shown.
- **Fix:** use smaller cells, about 1 km wide, and read the nearest cell first.
  Stop when the 20th result is nearer than the closest edge of any unread cell.
  Nothing left can beat it. In central Tokyo the search then reads one cell and
  4,000 places.
- **Cost:** a rare category never fills 20 results, so the search reads every
  cell. The worst case is a rare category in a crowded area. In Manhattan it
  reads 166 cells and 255,000 places.

Ship this first. If rare categories are too slow, key the index by cell and
category, so a pharmacy search never reads a hotel. That makes more and smaller
lists to maintain.

> **Missed:** our first answer listed four fixes that overlapped. It did not say
> which one ships first or what each one saves. Pick one, give its effect, then
> name the next.

## Deep dive: run three machines where one is enough

Searches reach 20,000 a second. Then one index machine dies.

- **What breaks:** the machines left take its share. If they were already near
  their limit, they slow down and fail in turn.
- **Fix:** size the fleet for the peak with machines missing. First measure one
  machine. Ours answered 36,400 searches a second on 8 CPUs, inside the latency
  budget and with all 200 million places. So one machine carries the peak. Run
  one in each of three zones, and the peak still fits when two are lost.
- **Cost:** two thirds of the fleet is spare, and each machine holds the full
  8.4 GB. Our load came from the same machine, with no real network and no TLS,
  so test again on your own servers before you trust one to carry it all.

We had guessed 2,000 searches a second, which made the fleet 15 machines. A
guess that is wrong by 18 times is why the test comes first. The order of the
work counts as well: the same index answered about 8,400 a second when it read
every cell, and 36,400 when it read the nearest first.

> **Missed:** capacity arithmetic. "Add replicas" is not an answer until it says
> how many, and what one of them can do.

## Deep dive: fill the index before it answers

An index machine restarts empty. On another day the worker stops for an hour.

- **What breaks:** an empty index answers "no places here", which looks like a
  true answer. A stopped worker makes search quietly old.
- **Fix:** a machine loads a snapshot that records its position in the change
  stream. It replays the changes after that position, and joins the load
  balancer only once it has caught up. Alert when the worker is more than a
  minute behind.
- **Read the whole snapshot before the first search.** If the index is a file
  mapped into memory, it opens at once but its data is still on the disk. Each
  search then waits for many small reads. Our first build did this: one machine
  served about 120 searches a second and failed at every higher rate we tried.
- **Cost:** Postgres keeps its change log until the worker has read it, so a
  stopped worker fills the database's disk. Set a limit on the log. A worker
  that falls past it rebuilds from a new snapshot.

If Postgres is down, searches and cached details go on. Edits fail with 503.

## Deep dive: page through a list that changes

A traveller has read 20 cafés and asks for more. Since the first page, one of those
cafés has closed and a new one has opened next door.

- **What breaks:** if the second page means "skip 20", the list has moved under it.
  The closed café pulls every later place up by one, so the traveller never sees
  the place that was 21st. A new café pushes the list down, and one place appears
  twice.
- **Fix:** the cursor holds the distance and the id of the last place shown. The
  next page starts after that pair, wherever it now is in the list. Two places
  at the same distance are kept apart by the id.
- **The centre stays where it was.** The traveller is walking, so their phone has a
  new position. Distances from a new centre cannot continue an old list. The cursor
  keeps the first centre, and a new position is a new search.
- **Cost:** the list is not a photograph. A café that opens nearer than the cursor
  appears only in the next search. A place that moves between two pages can appear
  twice, so the phone drops ids it already has.

## Deep dive: split the map when it outgrows one machine

The guide now wants hours, tags and a photo address in each result. An entry grows
from 42 bytes to 1 KB, so the index is 200 GB, and one machine no longer holds it.

```mermaid
flowchart LR
  S[Place service] --> M[Map: block to shard]
  S -->|part of the circle| A[(Shard A, ×3)]
  S -->|the other part| B[(Shard B, ×3)]
  A --> J[Merge: one entry per id, nearest 20]
  B --> J
  classDef new fill:#dbeafe,stroke:#2563eb
  class M,A,B,J new
```

- **What breaks:** if we split by a hash of the place's id, the neighbours of any
  point are on every shard. Each search then asks all of them and waits for the
  slowest.
- **Fix:** split by area. Cut the map into blocks with three-character geohash
  cells, about 156 km wide at the equator, and keep a small table that says which
  shard holds each block. The service lists the blocks that the circle touches and
  asks only their shards. Each one returns its nearest 20. The service merges them
  by distance and id, and keeps 20.
- **Borders are normal, not rare.** If people were spread evenly over such a block,
  a 5 km circle would cross its edge in about 1 search of 8, and a 1 km circle in
  1 of 40. If both blocks are on one shard, the search still asks one machine.
- **Busy blocks.** Tokyo's block gets far more searches than one in the ocean. Give
  its shard more copies, or move a quiet block away from it. A table allows both,
  and a hash does not.
- **Cost:** a search on a border is as slow as the slower shard. Every shard needs
  its own copies, its own snapshot and its own place in the change stream.

A shard does not answer. The other half of the circle is still useful, but the list
must not look whole:

- If a shard has not answered after 50 ms, ask another copy of it too. Stop waiting
  at 150 ms, which leaves time to answer within 200 ms.
- If no copy answers, return what came back with `"complete": false`. The app says
  "some places are missing". It must not say "no cafés here".
- Give no cursor with a list that has a hole. The next page would start after
  places nobody has seen. The app repeats the search instead.

## Deep dive: move a place to another shard

A food truck's owner corrects its address. The old one is on shard A, and the new
one is on shard B.

```mermaid
sequenceDiagram
  participant P as Postgres
  participant W as Index worker
  participant A as Shard A (old)
  participant B as Shard B (new)
  P->>W: truck changed, version 9
  W->>B: add truck, version 9
  B-->>W: stored
  Note over W: a crash here leaves it on both
  W->>A: remove truck, older than version 9
  A-->>W: removed
  W->>P: change is done
```

- **What breaks:** two shards cannot change in one step. If the truck leaves A
  first and the worker stops, the truck is on no shard and no search finds it.
- **Fix:** add first, then remove. The worker marks the change as done only after
  both. If it stops between them, the stream sends the change again, and both steps
  can be repeated without harm.
- **The worker must know the old block.** The place as it is now holds only the new
  address. So the edit saves the old block beside the new version, in the same
  transaction.
- **Now the index needs versions.** Two workers may handle the same truck, one for
  each shard. A shard refuses an entry older than the one it has, and remembers a
  removal long enough to refuse a late old copy. When a search gets the truck from
  both shards, it keeps the entry with the higher version, and only then checks the
  distance.
- **Cost:** for a moment, a circle that touches only shard A shows the truck at its
  old address. The details page reads the place by id, so it is right.

We did not build the split. One machine holds our whole index, and the widths and
shares above are arithmetic.

## Other designs that work

- **PostGIS.** Keep the search in the database. A spatial index finds candidates
  and [`ST_DWithin`](https://postgis.net/docs/ST_DWithin.html) checks the
  distance in metres on the `geography` type. An edit is searchable as soon as
  it commits, and there is no worker. Pick it first for a smaller service.
  Order by `position <-> center`, so the index returns the nearest first and the
  query stops at 20. Ours answered 2,181 searches a second that way on 8 CPUs,
  with 90 million places and all of them in memory. Sorting by `ST_Distance` gave
  about 700. The peak of 20,000 needs ten such machines before any spare ones.
- **Redis `GEOSEARCH`.** It does steps 2 to 5 for you. It has no category
  filter, so keep one set per category.
- **Quadtree, S2 or H3.** A quadtree splits busy areas further. S2 and H3 cells
  vary less in size across the globe. The search steps stay the same.

Do not cache answers by the person's exact position. Almost no two searches
share one. Cache the candidates of a cell, then compute distances per person.

## Say it in a minute

"There are 5,000 searches for each edit, so I serve searches from memory and
keep Postgres as the source of truth. The index maps grid cells to places, and
the whole world is under 10 GB, so every machine holds all of it. A search
lists the cells its circle touches, computes exact distances, and returns the
nearest 20. In a crowded centre it reads outwards and stops when nothing unread
can be nearer. Edits go to Postgres. A worker follows the change stream, reads
each changed place again and replaces it in the index, so a repeat does no harm.
Search stays up when Postgres is down, and it may be a few seconds old."

## How this lesson was made

Grind, by Lycana, marked our first answer, which searched in
PostGIS. This lesson searches in memory, so it keeps only the **Met** and
**Missed** notes that apply to both. Then we built the search and measured it
with 90 million real places, and with copies of them up to 200 million. We did
not build the details page, the endpoints for owners, Redis, or the split into
shards. The code and the
results are in the
[nearby places experiment](../../../../experiments/nearby-places/).
