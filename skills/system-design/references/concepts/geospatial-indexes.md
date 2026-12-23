---
title: Geospatial indexes
family: reads
summary: How a nearby search narrows millions of places to a few thousand. Cut the map into cells, read the ones a circle touches, and handle crowded areas.
---

# Geospatial indexes

A nearby search asks for cafés within 1 km of a point, out of 200 million
places. A scan computes 200 million distances per search. An index must narrow
the candidates first.

## Why two plain indexes fail

An index on latitude and one on longitude each return a band around the
world. Their intersection is small, but each band holds millions of rows
before it is intersected. A spatial index groups places that are near each
other in space.

## Geohash cells

A geohash splits the world into a grid and names each cell with a string.
Every extra character splits the cell into 32 smaller ones. Places in one cell
share a prefix, so a prefix lookup in an ordinary sorted index finds them.

| Length | Cell size, roughly |
| --- | --- |
| 4 | 39 km × 20 km |
| 5 | 4.9 km × 4.9 km |
| 6 | 1.2 km × 0.6 km |
| 7 | 153 m × 153 m |

Other indexes do the same job: a quadtree splits busy areas further, Google's
S2 uses cells on a sphere, and PostGIS uses an R-tree over shapes.

## The edge problem

A searcher near the edge of a cell has neighbours in the next cell. Reading
only their own cell misses them. Draw the square around the circle, read every
cell that the circle touches, then filter by true distance.

```mermaid
flowchart LR
  Q[Circle: centre and radius] --> B[Square around it]
  B --> L[Every cell the circle touches]
  L --> D[True distance to each place]
```

A common shortcut always reads nine cells: the one with the person in it, and
the ring around it. Nine cells cover the whole circle only when each cell is at
least as wide and as tall as the radius. The table gives sizes at the equator. Cells keep their height but
get narrower towards the poles: a length-5 cell is 4.9 km wide in Singapore,
4.0 km in Tokyo and 2.4 km in Helsinki.

We measured the share of places that nine cells miss, with 90 million real
places. The numbers come from the
[nearby places experiment](../../../../experiments/nearby-places/).

| Cells | Radius | Singapore | Helsinki |
| --- | --- | --- | --- |
| Length 5 | 1 km | 0% | 0% |
| Length 5 | 5 km | 0.006% | 8.5% |
| Length 6 | 1 km | 5% | 12% |

A test in Singapore would have passed. At 1 km the circle touches at most four
length-5 cells, so the list is shorter than nine as well as complete.

## Dense cells

A 5 km search in central Tokyo touches ten length-5 cells, which hold 231,000
places. Two changes cut that:

- **Stop early.** Read the nearest cells first. Stop when you have 20 results
  and no unread cell can hold a nearer one.
- **Use smaller cells.** An early stop still reads the whole first cell. With
  length-6 cells, the same search reads one cell of 4,000 places.

A quadtree makes cells small only where places are dense, by splitting any square
that holds more than, say, 500 places.

An early stop does not help a category with few places. The search never finds
20, so it reads every cell in the circle.

## Where the index lives

Start with PostGIS. Edits and searches share one database, and an edit is
searchable when it commits. `ORDER BY position <-> center LIMIT 20` makes its
index stop early too. With 90 million places and 8 CPUs it answered 2,181 searches
a second, and about 700 when it sorted the whole circle by distance.

When the peak needs more than a few replicas, keep Postgres as the source of truth
and search an in-memory index (Redis `GEOSEARCH`, Elasticsearch, or a service of
your own that holds the cells). Ours answered 45,000 a second on the same places
and the same CPUs. Postgres can send out each change it commits. A worker follows
that stream and copies the changes to the index, so a new place appears within
seconds.

## In the interview

Name the two steps, and then the number that decides between databases. "The index
gives me the cells that the circle touches, and I check the true distance of each
place in them. I start with PostGIS and its replicas. If the peak needs more, I
search an index in memory."
