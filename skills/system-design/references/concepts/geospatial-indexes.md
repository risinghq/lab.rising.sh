---
title: Find what is near (geospatial indexes)
family: reads
summary: How a nearby search narrows millions of places to a few thousand. Cut the map into cells, read the ones a circle touches, and handle crowded areas.
---

# Find what is near

Somebody asks for cafés within 1 km, and you store 200 million places. To compute 200 million distances
for one search is far too slow. An index must first cut the list down to the few that can be near.

## Why two plain indexes fail

An index on latitude finds the places at the right height on the map. That is a band around the whole
world, with millions of places in it. An index on longitude finds a second band, from pole to pole. The
places you want are where the bands cross, but the database must read a whole band to find them.

So we need an index that keeps places together when they are near in both directions.

## Cut the map into cells

A geohash cuts the world into a grid and gives each cell a short text. Every extra
character cuts the cell into 32 smaller ones. Places in one cell share the start of their text, so an
ordinary sorted index finds them together.

| Length | Cell size, roughly |
| --- | --- |
| 4 | 39 km × 20 km |
| 5 | 4.9 km × 4.9 km |
| 6 | 1.2 km × 0.6 km |
| 7 | 153 m × 153 m |

## Read every cell that the circle touches

Somebody who stands near the edge of a cell has neighbours in the next one. Reading
only their own cell misses them. So:

```mermaid
flowchart LR
  Q[Circle: centre and radius] --> B[Square around it]
  B --> L[Every cell the circle touches]
  L --> D[True distance to each place]
```

The last step is needed because a cell is not a circle. They only bring candidates, and the true distance
decides.

> **A good place to stop the first time.** Cells, then the true distance: most nearby searches need no
> more. The next parts are about a shortcut that fails, and about crowded cities.

## A shortcut that misses places

Many designs always read nine cells: the one with the person in it, and the eight around it. That covers
the circle only when a cell is at least as wide and as tall as the radius.

Cells get narrower towards the poles. The table above is for the equator. A length-5 cell is 4.9 km wide
in Singapore, and 2.4 km in Helsinki. We searched 90 million real places and counted what nine cells
miss:

| Cells | Radius | Singapore | Helsinki |
| --- | --- | --- | --- |
| Length 5 | 5 km | 0.006% | 8.5% |
| Length 6 | 1 km | 5% | 12% |

A test in Singapore with length-5 cells would have passed. The numbers come from the
[nearby places experiment](../../../../experiments/nearby-places/).

## Crowded cells

A 5 km search in central Tokyo touches ten length-5 cells, and they hold 231,000
places. Two changes cut that:

- **Stop early.** Read the nearest cells first. Stop when you have 20 results
  and no unread cell can hold a nearer one.
- **Use smaller cells.** An early stop still reads the whole first cell. With
  length-6 cells, the same search reads one cell of 4,000 places.

## A rare category

**What breaks:** somebody looks for a violin maker. The search never finds 20, so an early stop never
comes, and it reads every cell in the circle.

**Fix:** keep a second index for each category: the category and the cell together. The search then reads
only violin makers. We have not measured this one.

## Start in Postgres

PostGIS is an extension that teaches Postgres about places. It has an index of this kind, and it can stop
early too. Edits and searches share one database, so a new place is found at once. With 90 million
places and 8 CPUs, ours answered 2,181 searches a second.

## When that is too slow

Search an index in memory, and keep Postgres as the source of truth. Redis has one built in, or you write a small service that holds the cells. Ours answered 45,000 searches a
second on the same places and the same CPUs.

## Other names you will hear

A quadtree cuts only the busy squares into smaller ones. S2, from Google, puts cells on a sphere. PostGIS
uses an R-tree. They all do the same job: few candidates, then the true distance.

## In the interview

Name the two steps, and then the number that decides between databases. "The index
gives me the cells that the circle touches, and I check the true distance of each
place in them. I start with PostGIS, which gave about 2,000 searches a second on one
machine, and add replicas. If the peak needs tens of thousands, I search an index in memory."
