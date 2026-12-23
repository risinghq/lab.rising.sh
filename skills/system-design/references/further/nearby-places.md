---
title: More on nearby places
summary: Opening hours that stay fresh, pages of a list that changes, and a map too large for one machine.
---

# More on nearby places

The [lesson](../lessons/nearby-places.md) finds the nearest places and keeps the whole
index on each machine. These parts go past its requirements. Read them when the lesson
is clear, or when an interviewer has time left.

## Two edges of the map

A degree of longitude is 111 km at the equator and 56 km in Oslo. So turn metres into degrees at the
latitude of each search. A square that crosses the 180° line, near Fiji, becomes two squares, one on each
side.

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

The version is a number in the row that grows by one with each edit. We did not build this part. The order of the steps is what shows the fault and
the fix, so draw them in an interview.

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

Our guide needs neither this part nor the next, and we did not build them.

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

