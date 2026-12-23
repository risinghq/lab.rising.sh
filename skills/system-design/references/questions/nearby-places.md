---
title: Nearby places
level: intermediate
summary: Find the pharmacies around a traveller, out of 200 million places, without reading the whole map.
brief: >-
  A travel app answers one question many times a day: what is around me? A
  traveller picks a kind of place and a distance, and gets a list with the
  nearest first. The people who run the places correct their own entries.
  Design the search and the corrections.
scale:
  - figure: 200M
    label: places, all over the world
  - figure: 500M
    label: searches on an average day
  - figure: 20K
    label: searches a second on a Friday evening
  - figure: 100K
    label: corrections and new places a day
  - figure: 5km
    label: the largest distance a traveller can pick; the smallest is 500 m
functional:
  - List the places around a point, up to a distance, of one kind or of every kind.
  - Show everything about one place.
  - Let the person who runs a place add it and correct it.
nonFunctional:
  - A list is ready in under 200 ms.
  - Every place inside the distance can be found, and none outside it is shown.
  - A correction is in the search after a few minutes at most.
  - People can search while the database is down, even if the list is a little old.
outOfScope:
  - Stars and reviews.
  - The way to the place.
  - Advertisements.
  - Pictures.
  - Checking that a person really runs the place.
concepts:
  - geospatial-indexes
  - read-through-caching
  - resource-apis
lesson: nearby-places
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the app must do, in three to five short sentences. Cover what a
      traveller gives and gets in a search, what they do with a place on the
      list, and how a wrong entry is corrected.
    points:
      - id: list-around
        required: true
        text: What a search takes, and what comes back.
        ask: What does the traveller tell the app, and in which order does the list come back?
        answer: A traveller gives a point and a distance, and perhaps a kind of place. The list starts with the nearest.
      - id: one-place
        required: true
        text: What the traveller does next.
        ask: The list is on the screen. What does the traveller want next?
        answer: They pick one place and read its address, its telephone number and when it is open.
      - id: correct-place
        required: true
        text: Who changes the data.
        ask: A pharmacy moves. How does the app find out?
        answer: The person who runs a place adds it, and corrects it when something changes.
      - id: straight-line
        required: false
        text: What "near" means here.
        answer: A straight line. Walking time would need a map of the streets.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Give each quality a number. Cover how long a search may take and for which
      share of searches, and how many searches and corrections a second there
      are. Then say what the list may not get wrong about distance.
    points:
      - id: time-of-search
        required: true
        text: A time for a search.
        ask: How long may a search take? Is that for the average search, or for nearly every one?
        answer: Under 200 ms at p99, at our servers.
      - id: many-reads
        required: true
        text: Searches and corrections side by side.
        ask: How many searches a second must it carry, and how many corrections? What does that tell you about the design?
        answer: 20,000 searches a second at the peak, and 1.2 corrections a second. About 5,000 searches for each correction over a day.
      - id: whole-circle
        required: true
        text: What the list may not get wrong.
        ask: Somebody searches 1 km. One place is at 990 m and another at 1,010 m. What must the list show?
        answer: A place at 990 m is in a list for 1 km, and a place at 1,010 m is not.
        concept: geospatial-indexes
      - id: old-list
        required: false
        text: What people get when the database is down.
        answer: A list that is a few minutes old. For a pharmacy that has been there for years, that is fine.
  - kind: entities
    minutes: 2
    prompt: >-
      Name what you store about one place, and who may change it. Then say which
      of those fields a search needs, and work out the memory they take for 200
      million places.
    points:
      - id: place
        required: true
        text: The full entry.
        ask: What do you store about one place? Does it cover everything the traveller reads, and who may change it?
        answer: "Place: name, kind, latitude, longitude, address, telephone, opening hours, and who runs it."
      - id: search-copy
        required: true
        text: The small copy that a search reads.
        ask: Which of those fields does a search need? How much memory do they take for 200 million places?
        answer: "Index entry: id, name, kind and the two coordinates. At 42 bytes each, all 200 million take 8.4 GB. It can be built again from the places."
        concept: geospatial-indexes
  - kind: api
    minutes: 5
    prompt: >-
      Give the calls to search, to read one place, and to add or correct one,
      with what goes in and what comes back. Say how a search is limited, and
      what comes back when a place is gone, belongs to someone else, or is saved
      by two people at once.
    points:
      - id: search-call
        required: true
        text: The search, with its limits.
        ask: Write the search call. What happens if a program asks for everything within 500 km?
        answer: GET /places/nearby with lat, lng, radius and category. It returns at most 20 places, each with its distance, and refuses a radius over 5 km with 400.
        concept: resource-apis
      - id: next-page
        required: false
        text: How to get the places after the first 20.
        answer: A cursor with the last distance and id. The next page starts after them.
      - id: read-call
        required: true
        text: The call for one place.
        ask: The traveller picks a place. What does the app call, and what if the place is gone?
        answer: GET /places/{id} returns 200 with the whole entry, or 404.
        concept: resource-apis
      - id: change-calls
        required: true
        text: The calls that add and correct.
        ask: How is a place added and corrected? What if it belongs to someone else, or two people save at once?
        answer: POST /places returns 201. PATCH /places/{id} returns 200, 403 for someone else's place, or 409 if the place changed in the meantime.
        concept: resource-apis
  - kind: design
    title: Look around
    minutes: 6
    scenario: >-
      A traveller in Helsinki has a headache and looks for a pharmacy, at most
      5 km away.
    prompt: >-
      Follow the search. Say how you get from 200 million places to a few
      thousand, which parts of the map you read when the traveller stands near
      an edge, and how you get from there to the 20 you return.
    points:
      - id: map-in-cells
        required: true
        text: The search starts from a part of the map.
        ask: Measuring the distance to 200 million places is too slow. How do you get to a few thousand?
        answer: An index in memory lists the places of each cell of a grid. Geohash, S2, H3, a quadtree and PostGIS are all good answers.
        concept: geospatial-indexes
      - id: cells-of-circle
        required: true
        text: The cells come from the circle.
        ask: The traveller stands near the edge of one part of the map. Which parts do you read, and how do you know that they are enough?
        answer: Draw a square around the circle, and read every cell in it that the circle touches. In Helsinki that is 12 to 16 cells of five characters.
        concept: geospatial-indexes
      - id: measure-the-rest
        required: true
        text: Then the true distance decides.
        ask: You now have some thousand places of every kind, and a few are 6 km away. How do they become the 20 that you return?
        answer: Keep the pharmacies, measure each one, drop those beyond 5 km, sort, and return 20.
      - id: measured-capacity
        required: false
        text: A number of machines that comes from a test.
        answer: One of ours answered 36,400 searches a second on 8 CPUs. Run three, in three zones, so that two can fail.
  - kind: design
    title: Read about one place
    minutes: 3
    scenario: >-
      The traveller picks the second pharmacy on the list and wants to know if it
      is still open. Few of the 200 million places are ever picked.
    prompt: >-
      Say where the opening hours are read, and what protects the database from
      the places everybody picks. Then say what the traveller reads if the hours
      changed a minute ago.
    points:
      - id: full-entry
        required: true
        text: Where the full entry is read.
        ask: Where are the opening hours read? Some places are picked all day. What saves the database from them?
        answer: By id, from Redis. If it is not there, from Postgres, and Redis keeps it for 5 minutes.
        concept: read-through-caching
      - id: drop-old-copy
        required: true
        text: A correction replaces the old copy.
        ask: The pharmacy changed its hours a minute ago. What does the traveller read, and what makes that happen?
        answer: The service writes the new entry to Postgres. The index worker reads the change and renews the copy in Redis. If that fails, the 5 minutes end the old copy.
        concept: read-through-caching
      - id: late-reader
        required: false
        text: A slow reader cannot put the old hours back.
        answer: A server may read the entry just before the correction and store it in Redis just after. Keep the version with the copy, and let Redis refuse an older one.
        concept: read-through-caching
  - kind: design
    title: Correct an entry
    minutes: 4
    scenario: >-
      The pharmacy moves to the next street. The person who runs it corrects the
      address, and expects new customers there in the evening.
    prompt: >-
      Follow the new address. Say what is written before the service answers,
      how the search learns of it and how late, and what a person finds who
      searches in the old street that evening.
    points:
      - id: database-first
        required: true
        text: One store has the truth.
        ask: What does the service write before it answers? It crashes right after the first write. Which store is right?
        answer: The service writes to Postgres and answers. It does not write to the index. A crash between two writes would leave them different for good.
      - id: follows-changes
        required: true
        text: The index follows by itself.
        ask: How does the search hear about the new address, and how long does that take?
        answer: A worker follows the list of changes that Postgres keeps. It reads each changed place again and puts it into every copy of the index, after a few seconds.
        concept: geospatial-indexes
      - id: one-entry-only
        required: true
        text: The place is not in two streets.
        ask: Somebody searches in the old street that evening. What do they find, and why?
        answer: The worker replaces the entry of that place. It leaves the old cell and enters the new one.
        concept: geospatial-indexes
  - kind: deep-dive
    title: Missing in Helsinki
    minutes: 5
    prompt: >-
      The team tested in Singapore, where every search was right. In Helsinki,
      searches of 5 km miss one place in twelve. The code reads the traveller's
      cell and the eight around it. Why does it fail only there?
    points:
      - id: narrow-cells
        required: true
        text: Says what is different in the north.
        ask: How wide is one cell in Singapore, and how wide in Helsinki?
        answer: Geohash cells get narrower away from the equator. A cell of five characters is 4.9 km wide in Singapore and 2.4 km in Helsinki, so nine of them do not cover the circle.
        concept: geospatial-indexes
      - id: count-the-cells
        required: true
        text: Does not assume nine.
        ask: How does your code choose the cells now? Would it still be right in the north of Norway?
        answer: Work out the cells from the square around the circle, at the latitude of the search.
        concept: geospatial-indexes
      - id: test-that-fails
        required: false
        text: Adds a test that would have found it.
        answer: Compare with a plain scan of all distances, at several latitudes and on both sides of the 180° line.
  - kind: deep-dive
    title: Too many places in Tokyo
    minutes: 5
    prompt: >-
      A search of 5 km in the centre of Tokyo reads 231,000 places to return 20.
      Every distance is right, and the machine is busy. What do you change first?
    points:
      - id: wasted-work
        required: true
        text: Says where the time goes.
        ask: What does the machine do with each of those 231,000 places, and for whom?
        answer: It works out the distance to each one, for places that nobody will see.
      - id: near-cells-first
        required: true
        text: Reads less, and the list is still right.
        ask: Your change reads fewer places. How do you know that none of the 20 nearest is missing?
        answer: Use cells of about 1 km and begin with the nearest. Stop when 20 places are nearer than the edge of every unread cell. This search then reads 4,000 places.
        concept: geospatial-indexes
      - id: rare-kind
        required: false
        text: Knows when this does not help.
        answer: With a rare kind of place the 20 are never reached, so every cell is read. A list for each cell and kind solves that, and is more to keep up to date.
        concept: geospatial-indexes
  - kind: deep-dive
    title: Nothing around here
    minutes: 5
    prompt: >-
      After a restart, one of the three machines tells everyone that there is
      nothing around them. No alarm fires, because each answer has status 200.
      What went wrong, and how do you bring a machine back?
    points:
      - id: empty-is-valid
        required: true
        text: Says why nobody noticed.
        ask: What was in the machine's memory when it answered? Why does its answer look correct?
        answer: The machine answered before its index was full. An empty list is also the right answer in a desert.
      - id: ready-when-full
        required: true
        text: Lets it answer only when it is ready.
        ask: A machine starts with empty memory. What must happen before it gets its first search?
        answer: The machine loads a saved copy of the index, applies the changes made since then, and only then joins the load balancer.
        concept: geospatial-indexes
      - id: late-worker
        required: false
        text: Sees an index that is too old.
        answer: An alarm fires when the worker is more than a minute behind. Otherwise the search gets old and nobody knows.
---

**Postgres** has the full entry of every place. Searches never ask it. They read
a **map index** in memory, which has a few fields of each place, sorted into the
cells of a grid. Each copy of the index holds the whole world.

```mermaid
flowchart LR
  T[Traveller] -->|search, read| S[Place servers]
  O[Place owner] -->|add, correct| S
  S -->|cells of the circle| I[Map index, ×3]
  S -->|one place| R[(Redis: 5 min)]
  S -->|corrections, misses| PG[(Postgres: places)]
  PG -->|changes| W[Worker]
  W -->|replace entry| I
  W -->|new details| R
```

## A search

The server draws a square around the circle and lists the cells that the circle
touches. It reads them from the nearest outwards, keeps the right kind of place
and measures each distance. It stops when it has 20 and no unread cell can have a
nearer one. The index has the names too, so the list needs no other store.

## One place

The full entry comes from Redis by id, or from Postgres the first time. Each copy
has the version of its place. After a correction, the worker writes the new copy, and Redis refuses
one that is older than what it holds. So a server that read the place just before
the correction cannot put the old hours back.

## A correction

The server writes to Postgres and answers. A worker follows the changes, reads
the place again and replaces its entry in Redis and in all three indexes. It may do the same
change twice, and the result is the same.

## When something fails

If Postgres is down, people can search, and read places that Redis has. Nobody
can correct an entry. If an index machine is lost, the two others carry the
peak, because one of them could. A new machine starts from a saved copy and joins
when it has the latest changes.

## Trade-offs

- The index is fast, and a few seconds behind the database.
- PostGIS needs no index of our own and no worker. Ours answered about 2,200
  searches a second, so the peak needs ten of them. For a smaller app it is the
  better choice.
- Small cells help in a city. In the country, a search reads many empty ones.
