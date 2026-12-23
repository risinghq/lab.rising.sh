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

Arithmetic: 500 million searches a day are 5,800 a second on average, and the peak is 20,000. Edits
average 1.2 a second, so there are 5,000 searches for each edit.

## Core entities

```mermaid
erDiagram
  OWNER ||--o{ PLACE : manages
  CATEGORY ||--o{ PLACE : describes
  PLACE ||--|| INDEX_ENTRY : "is copied into"
  CELL ||--o{ INDEX_ENTRY : groups
```

- **Place:** the name, address, coordinates, category and status.
- **Owner:** who may edit the place.
- **Cell:** one square of the map grid.
- **Index entry:** the few fields a search needs, copied from the place. Our index is a copy in the memory
  of other machines. It is not a database index.

## API

- `GET /places/nearby?lat=1.3048&lng=103.8318&radius=1000&category=pharmacy&limit=20`
  returns `200 {places: [{id, name, category, distance}], nextCursor}`.
- `GET /places/{id}` returns the details, or `404`.
- `POST /places` returns `201` with the new place. The owner comes from the
  session.
- `PATCH /places/{id}` returns `200`, or `403` when the caller is not the owner. It returns `409` when
  somebody else changed the place after the caller read it.

The search refuses a radius over 5 km and coordinates off the map with `400`. The cursor says where
the last page stopped.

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

## Design: keep the places in memory

**What is missing:** a search that one machine can answer thousands of times a second,
without Postgres.

**Does it fit in memory?** A search needs an id, two coordinates, a category and the name. That is 42
bytes in our build, so 200 million places take 8.4 GB. One machine can hold the whole world.

## Design: cut the map into cells

**What is missing:** the machine must find the near places without looking at the rest.

```mermaid
flowchart LR
  C[Client] --> LB[Load balancer] --> S[Place service]
  S -->|read cells and names| I[(Location index, ×N)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class I new
```

Cut the map into cells, like squared paper, and keep a list of the places in each. We use geohash. It
gives every cell a short text, and each added character cuts the cell into 32
smaller ones. Five characters make a cell about 4.9 km wide in Singapore. In memory, the text of a
cell then leads to the list of its places.

## Design: run a search

A search for a pharmacy within 1 km of a point runs like this:

1. Find the cell that holds the point.
2. Read that cell and the eight around it, because the point can lie near an edge.
   Keep the pharmacies.
3. Work out the true distance to each one and drop those beyond 1,000 m.
4. Sort by distance, then by id. Take 20.

Step 3 makes the radius exact. The cells only narrow the choice. See
[find what is near](../concepts/geospatial-indexes.md).

Nine cells are enough here, and not everywhere. The first deep dive repairs that.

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
the service keeps it in Redis for 5 minutes.

## Design: the index follows the database

**What is missing:** the places now live in Postgres and in the index, and an owner's
edit has to reach both.

**What breaks:** the service could write both itself. If it crashes between the two writes, the place
never appears in search.

**Fix:** the service writes only to Postgres. Postgres can send every change it stores to another
program, in order. This is called its change stream. A small program, the index worker, reads the
stream and updates every copy of the index.

```mermaid
flowchart LR
  O[Owner] --> S[Place service]
  S -->|write| P[(Postgres)]
  P -->|changes| W[Index worker]
  W -->|apply| I[(Index, ×N)]
  W -->|new details| R[(Redis)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class W new
```

The stream only has to say which place changed. The worker reads that place as it is now, and
replaces its entry in the index and in Redis.

**Cost:** search is a few seconds old.

> **A good place to stop the first time.** Searches are fast, they survive a lost Postgres, and an
> edit arrives in seconds. Try the first question of the [drill](../quizzes/nearby-places.md). The deep
> dives below are about places the search misses, crowded city
> centres, and machines that fail.

## Deep dive: read every cell the circle touches

The design above reads nine cells. In Singapore that is almost enough. In Helsinki it loses places.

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
  is 4.9 km wide in Singapore and 2.4 km wide in Helsinki, so nine cells there do
  not cover a 5 km circle. We measured it: searches around Helsinki missed 8.5% of
  the places in the circle. Around Singapore they missed 0.006%, so a test there
  would have passed.
- **Fix:** do not assume nine. Draw the square that contains the circle, list every
  cell in it, and skip the corner cells that the circle does not reach.
- **Cost:** the number of cells changes per search. A 5 km search touched 7 to
  12 cells in Singapore and 12 to 16 in Helsinki.

## Deep dive: the same change comes twice

The index worker crashes, starts again, and Postgres sends it a change that it already had.

- **What breaks:** a worker that applied the change itself could put back something older.
- **Fix:** the worker uses the change only to learn which place to read. It reads the place as it is
  now, so doing it twice gives the same result.
- **Cost:** one more read by id for every change.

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
- **Fix:** read the nearest cell first, then the next. Stop when the 20th result is nearer than the
  closest edge of any unread cell, because nothing left can beat it.
- **Then make the cells smaller.** The search always reads one whole cell, and a 5 km cell is still
  40,000 places. With cells about 1 km wide, it reads one cell of 4,000.
- **Cost:** a rare category never fills 20 results. The next section is about it.

## Deep dive: a rare category in a crowded area

Someone looks for a locksmith in Manhattan. There are not 20 of them near, so the search never stops
early.

- **What breaks:** it reads 166 cells and 255,000 places.
- **Fix:** keep one list for each pair of cell and category, such as "this cell, locksmiths". The search
  then never reads a hotel.
- **Cost:** more and smaller lists to maintain. Do it only when rare categories are too slow.

> **Common mistake:** listing several fixes for a crowded area at once. Pick the
> one that ships first, say what it saves, then name the next.

## Deep dive: run three machines where one is enough

Searches reach 20,000 a second. Then one index machine dies.

- **What breaks:** the machines left take its share. If they were already near
  their limit, they slow down and fail in turn.
- **Fix:** size the fleet for the peak with machines missing. First measure one machine. Ours
  answered 36,400 searches a second on 8 CPUs, with all 200 million places. So one machine carries
  the peak. Run one in each of three buildings, and the peak still fits when two are lost.
- **Cost:** two thirds of the fleet is spare. We tested without a real network, so test again on
  your own servers.

> **Common mistake:** "add replicas" with no number. Say what one machine can
> do, then how many the peak needs with some of them lost.

## Deep dive: fill the index before it answers

An index machine restarts empty.

- **What breaks:** an empty index answers "no places here", which looks like a true answer.
- **Fix:** the machine first loads a saved copy of the index, called a snapshot. It then applies the
  changes since that copy. Only then does the load balancer send it searches.
- **Cost:** somebody has to save a snapshot now and then, and keep the changes since the last one.

Load all of it into memory before the first search. Our first build left most of it on the disk, and
one machine served about 120 searches a second.

## Deep dive: the index worker stops

The worker stops for an hour, and nobody notices.

- **What breaks:** search is quietly old. And Postgres keeps every change until the worker has read
  it, so its disk fills.
- **Fix:** raise an alarm when the worker is more than a minute behind. Set a limit on the changes
  that Postgres keeps. A worker that falls past the limit builds the index again.
- **Cost:** that rebuild reads all 200 million places.

## Deep dive: Postgres is down

- **What still works:** searches, and for 5 minutes the details of places that Redis still holds.
- **What breaks:** a place that nobody opened in the last 5 minutes has no details, and edits fail.
- **Fix:** show what the list knows: the name, category and distance. Answer an edit with 503.

## Other designs that work

- **Stay with PostGIS.** Pick it for a smaller service. Let its index return the nearest places first, so
  the query stops at 20. That gave 2,181 searches a second. Working out all distances and then sorting
  gave about 700. The [experiment](../../../../experiments/nearby-places/) has both queries.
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
details page, the endpoints for owners, or Redis. The
code, the results and the guesses the numbers proved wrong are in the
[nearby places experiment](../../../../experiments/nearby-places/).

## Go further

[More on nearby places](../further/nearby-places.md) keeps opening hours fresh, pages
through a list that changes, and splits the map when it outgrows one machine.
