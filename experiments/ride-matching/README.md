---
title: Match riders with drivers
summary: Find the nearest driver that no other rider is being offered, while 300,000 of them move and servers die.
source: https://lab.rising.sh/practice/ride-matching/
started: 2026-12-14
question: ride-matching
status: done
lesson: When work passes from one owner to the next, store who must continue it and when.
---

## Brief

Our own interview question asks for the matching of a ride app. A rider asks for
a car, and the app offers the ride to one driver after another until somebody
says yes.

The scale is 300,000 drivers who each send their position every four seconds, so
75,000 positions a second. At the peak, 100 riders a second ask for a car. A
driver must never hold two rides, and a ride must never be forgotten.

The question says what happens when an offer ends, when two servers want the same
driver and when a server dies. Nobody had tried it. This experiment builds the
design and breaks it on purpose.

## Design

- The positions live in the memory of the matching servers, by grid cell. They
  are never written to a disk. After a restart the drivers fill them again.
- The states of drivers and rides live in Postgres. An offer is one statement
  that changes the driver only while the driver is free.
- The end of an offer is stored twice: with the driver, who is free again after
  it, and with the ride, which needs its next driver then.
- Every ride carries the time when somebody must look at it again. Any server
  may take a ride whose time has come. So an offer that ended, a driver who said
  no and a server that died are all the same case.
- A server that takes a ride gets a turn number. With an old number it can no
  longer make an offer.
- The map has to know roughly who is free. Otherwise it offers the same busy
  drivers again and again, and Postgres refuses each one. A position
  carries that word, and Postgres still decides.
- The twenty nearest by straight line are put in order by their minutes by road.

The [lesson](../../skills/system-design/references/lessons/ride-matching.md) goes
through the design step by step, with diagrams.

## Build

`src/` is the service:

- `schema.sql`: the drivers, the rides and the offers.
- `positions.ts`: the grid in memory, and the search for the nearest.
- `rides.ts`: every change of a ride or a driver.
- `matcher.ts`: finds the next driver for each ride whose time has come.
- `assign.ts`: the best plan for many riders and many drivers at once. Only the
  test of the hour after a concert uses it.

The city, its roads and the phones of the drivers are programs in `bench/`.

`bun run measure` starts a Postgres and a Redis of its own, runs every test in
`bench/`, and writes `results.json` and the charts. It needs Linux, Postgres 18
and Redis 8.

```sh
cd experiments/ride-matching
bun run measure
```

## Measurements

The runs used a 24-core server (AMD EPYC 7B13), twice. The city, its roads and
the phones are programs, and the service, Postgres and Redis are real.

| Claim in our first text | Measured |
| --- | --- |
| Positions belong in memory, and the drivers refill them in 4 seconds. | **Yes.** But a map that is half full gives the wrong driver, without an error. |
| Ask the road map about the 20 nearest by straight line. | **More than needed.** Ten hold the best driver for 99.7 of 100 riders. |
| The map must know who is free. | **Yes, and more than we thought.** With 95 of 100 drivers busy, 37% of the searches find nobody free among the 20 nearest. |
| One conditional change decides between two servers. | **Yes.** Without it, 1,997 of 2,000 pairs of riders got the same driver. |
| The end of an offer is stored with the offer, so no server has to remember it. | **Half wrong.** It set the driver free. Nobody had to continue the ride. 1,542 of 6,000 searched forever. |
| Waiting two seconds to plan together is worth it where riders are more than drivers. | **Wrong place.** It helps most when the drivers can just serve all riders. |

### One machine's memory is far more than enough

| Where the positions live | Positions a second | One search |
| --- | --- | --- |
| Memory of the matching server | 53 million | 14 µs |
| Redis | 1.2 million | 99 µs |
| Postgres | 332,000 | not tried |

We need 75,000 a second, so all three can do it. Postgres also writes 158
bytes to its log for each position. That is 12 MB a second for something
that is worthless after four seconds.

### No cell size is right everywhere

The usual search reads the rider's cell and the eight around it.

| Drivers in a km² | Cell of 250 m: the nearest is right | Cell of 2 km: one search |
| --- | --- | --- |
| 2 | 64% | 6 µs |
| 20 | 99.9% | 33 µs |
| 100 | 100% | 169 µs |

Small cells miss drivers at the edge of the city. Large cells read hundreds of
them in the centre. A search that goes on in rings until no nearer driver is
possible was right every time, in 4 to 85 µs.

### Ten drivers are enough for the road map

The city has a river with a few bridges, so the nearest driver can be on the
wrong side.

| Drivers asked about | The best one is among them | Lost by 1 of 100 riders, near the river |
| --- | --- | --- |
| 1 | 72 to 79% | about 4 minutes |
| 5 | 99% | up to 3 seconds |
| 10 | 99.7% | nothing |
| 20 | all | nothing |

### A ride can be forgotten when the server that asked dies

We killed a server every three seconds while 6,000 people asked for a car.

| The end of the offer is | Rides that were done | Rides that searched forever |
| --- | --- | --- |
| a time in the ride's row | 5,998 of 6,000 | 0 |
| a timer in the server | 4,458 of 6,000 | 1,542 |

With the time in the row, two rides were still open when the test stopped, 90
seconds after the last request. Without any kill it was also two. We repeated the
test on a smaller machine and watched for longer. The two open rides had met
seven and eleven drivers who said no or nothing, and both were done 23 seconds
later.

In both cases no driver had two rides and no ride had two drivers. The database
kept its rules. The second design lost the rides because nobody looked at them
again.

### Planning together helps when the drivers can just serve the riders

The town has 150 drivers in all three rows. They take the next ride when one
ends.

| Average wait | Each rider at once | All riders of 2 seconds together |
| --- | --- | --- |
| A quiet town: 173 riders in an hour | 95 s | 96 s |
| A busy hour: 704 riders, about as many as the drivers can take | 630 s | 329 s |
| After a concert: 2,000 riders in five minutes | 781 s, 176 served | 773 s, 178 served |

![Bar chart: planning all riders together every two seconds halves the mean wait, unless the longest wait always goes first](charts/matched-together.svg)

With far too few drivers, every driver is taken whatever the plan says. In the
quiet town two riders rarely want the same driver.

The best plan passes some riders over. To serve the longest wait first is fair,
and it loses nearly all of the gain: 609 seconds.

### What these numbers do not show

- The city is invented. Its roads, its river and its riders follow simple rules,
  and real traffic does not. The order of the results should hold. The exact
  minutes will not.
- Everything ran on one machine, so a real network adds its own time.
- The phones are programs that answer by chance. Half of the rides got their
  yes within about five seconds. That says how our invented drivers behave.
- A second machine with the same positions is not built. Neither is a limit on
  how often a rider may be passed over.

## Comparison

There was no outside grading of this design. We compare the build with what our
own question and concept page said before it.

The rules about drivers were right: one conditional change is enough
to keep two riders from one driver, in every race we tried. The text was wrong
where nothing breaks loudly. It set the driver free after an offer and left the
rider waiting. It sent the reader to plan rides together in the one case where a
plan cannot help. The texts now say what we measured.

## Lesson

When work passes from one owner to the next, store who must continue it and
when. A lock that ends by itself frees the thing that was held. It does not
continue the work.
