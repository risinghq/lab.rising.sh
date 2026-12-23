---
title: Nearby places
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

## Functional requirements

- A person searches for places within a radius of a point, with an optional
  category.
- A person opens a place and sees its details.
- A business owner adds a place and changes it.

## Non-functional requirements

- A search answers in under 200 ms at p99.
- The system serves 20,000 searches a second over 200 million places.
- No place inside the circle is missing, unless its edit is seconds old.
- An edit shows in search within a few minutes. We aim for seconds.
- Search keeps working when Postgres is down.

Arithmetic: 500 million searches a day is 5,800 a second on average, so the
peak is about 3.5 times that. Edits average 1.2 a second, or one for every
5,000 searches. An index entry holds an id, two coordinates, a category and the
name. That is 42 bytes in our build, so 200 million entries take 8.4 GB. One
machine can hold the whole world in memory. With so few edits, searches and
edits can scale apart.

## Core entities

```mermaid
erDiagram
  OWNER ||--o{ PLACE : manages
  CATEGORY ||--o{ PLACE : describes
  PLACE ||--|| INDEX_ENTRY : "is copied into"
  CELL ||--o{ INDEX_ENTRY : groups
```

- **Place:** the name, address, coordinates, category, status and a version that
  goes up on every edit, so an old copy is easy to spot.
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

## Design: ask the database first

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer] --> S[Place service]
  S -->|nearest 20| P[(Postgres: places)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,P new
```

Start with one table of places. PostGIS adds maps to Postgres: a column for a point
on the globe, an index over those points, and a query for the nearest 20 within a
radius. An edit shows in search as soon as it is saved, and there is no second copy
to look after.

A smaller service can stop here. Ours answered 2,181 searches a second on 8 CPUs,
with 90 million places and all of them in memory. Two of our targets fail:

- The peak is 20,000 searches a second. That takes ten such machines, before any
  spare ones.
- Search has to keep working when Postgres is down.

## Design: search the cells around a point

**What is missing:** a search that one machine can answer thousands of times a second,
without Postgres. All 200 million entries fit in memory, so the question is how to
find the near ones without looking at the rest.

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer] --> S[Place service]
  S -->|read cells and names| I[(Location index, ×N)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class I new
```

Cut the map into cells, and keep a list of the places in each. We use geohash. It
gives every cell a short text, and each added character cuts the cell into 32
smaller ones. Five characters make a cell about 4.9 km wide in Singapore. The index
is then a map in memory, from a cell's text to its places.

A search for a pharmacy within 1 km of a point runs like this:

1. Find the cell that holds the point.
2. Read that cell and the eight around it, because the point can lie near an edge.
   Keep the pharmacies.
3. Compute the true distance to each one and drop those beyond 1,000 m.
4. Sort by distance, then by id. Take 20 and read their names from the index.

Step 3 is what makes the radius exact. Cells only narrow the candidates. See
[geospatial indexes](../concepts/geospatial-indexes.md).

The names are more than half of the index. They are worth it: without them, the
peak would ask another store for 400,000 names a second.

## Design: read a place by its id

**What is missing:** the index holds only what a list needs. The address and the
hours are still in Postgres. One read by id is cheap there, but when Postgres is down
a person would see a list of places and could open none of them.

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
the service keeps it in Redis for 5 minutes, together with its version. Search
and details share one place service, so the diagram draws it once.

## Design: the index follows the database

**What is missing:** the places now live in Postgres and in the index, and an owner's
edit has to reach both.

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
one worker does all its writes. Redis has many writers, so it does need them:
without a version, a slow server could put
[the old opening hours](../further/nearby-places.md) back.

## Deep dive: read every cell the circle touches

The first design reads nine cells. In Singapore that is enough. In Helsinki it loses
places.

```mermaid
flowchart LR
  Q[Circle: centre and radius] --> B[Bounding square]
  B --> L[Every cell the circle touches]
  L --> D[Exact distance to each candidate]
  D --> T[Nearest 20]
  classDef new fill:#dbeafe,stroke:#2563eb
  class B,L new
```

- **What breaks:** nine cells cover the circle only while a cell is at least as wide
  as the radius. Geohash cells narrow away from the equator. A five-character cell
  is 4.9 km wide in Singapore and 2.5 km wide in Helsinki, so nine cells there do
  not cover a 5 km circle. We measured it: searches around Helsinki missed 8.5% of
  the places in the circle. Around Singapore they missed 0.006%, so a test there
  would have passed.
- **Fix:** do not assume nine. Draw the square that contains the circle, list every
  cell in it, and skip the corner cells that the circle does not reach. Convert metres to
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

> **Common mistake:** listing several fixes for a crowded area at once. Pick the
> one that ships first, say what it saves, then name the next.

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

A guess of 2,000 searches a second would have asked for ten machines, before any
spare ones. A
guess can be wrong by 18 times, which is why the test comes first. The order of
the work counts as well: the same index answered about 8,400 a second when it
read every cell, and 36,400 when it read the nearest first.

> **Common mistake:** "add replicas" with no number. Say what one machine can
> do, then how many the peak needs with some of them lost.

## Deep dive: fill the index before it answers

An index machine restarts empty. On another day the worker stops for an hour.

- **What breaks:** an empty index answers "no places here", which looks like a
  true answer. A stopped worker makes search quietly old.
- **Fix:** a machine loads a snapshot that records its position in the change
  stream. It replays the changes after that position, and joins the load
  balancer only once it has caught up. The worker stores the changes since the last
  snapshot, so a new machine can read them. Alert when the worker is more than a
  minute behind.
- **Read the whole snapshot before the first search.** If the index is a file
  mapped into memory, it opens at once but its data is still on the disk. Each
  search then waits for many small reads. Our first build did this: one machine
  served about 120 searches a second and failed at every higher rate we tried.
- **Cost:** Postgres keeps its change log until the worker has read it, so a
  stopped worker fills the database's disk. Set a limit on the log. A worker
  that falls past it rebuilds from a new snapshot.

If Postgres is down, searches go on, and so do the details of places that Redis still
holds. A place that nobody opened in the last 5 minutes shows what the list knows: its name,
category and distance. Edits fail with 503.

## Other designs that work

- **Stay with PostGIS.** Pick it for a smaller service.
  [`ST_DWithin`](https://postgis.net/docs/ST_DWithin.html) checks the distance in
  metres on the `geography` type. Order by `position <-> center`, so the index
  returns the nearest first and the query stops at 20. That is how ours reached
  2,181 searches a second. Sorting by `ST_Distance` gave about 700.
- **Redis `GEOSEARCH`.** It finds the cells, the distances and the order for you. It has no category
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

## Built and measured

We built the search in memory and in PostGIS, and measured it with 90 million
real places and with copies of them up to 200 million. We did not build the
details page, the endpoints for owners, Redis, or the split into shards. The
code, the results and the guesses the numbers proved wrong are in the
[nearby places experiment](../../../../experiments/nearby-places/).

## Go further

[More on nearby places](../further/nearby-places.md) keeps opening hours fresh, pages
through a list that changes, and splits the map when it outgrows one machine.
