---
title: Match riders with drivers
summary: Find the nearest driver that no other rider is being offered, while 300,000 of them move and servers die.
source: https://lab.rising.sh/practice/ride-matching/
started: 2026-12-14
status: building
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
