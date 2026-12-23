---
title: Ride matching
summary: Find the nearest driver who is really free, offer the ride to one at a time, and lose no rider when a server dies.
---

# Worked example: ride matching

## The problem

A rider stands on a street corner and asks for a car. The service finds a driver
nearby and offers them the ride. If the driver says no, or nothing, the next one
is asked.

- Scale: 300,000 drivers are on the road, and each sends their position every four
  seconds. At the peak, 100 riders ask for a car every second.
- Out of scope: prices, payment, shared rides, and the route during the ride.

Four questions change the design. Ask them, then state the answer you assume:

- **Is a driver assigned or asked?** Asked. A driver may say no, so a match is an
  offer with an end.
- **How long may a rider wait for a yes?** Most have a driver within 30 seconds. A
  driver has 12 seconds to answer, so there is time for about two.
- **May a driver hold two offers?** No. A driver has one offer or one ride.
- **What if a position is lost?** Nothing. The next one comes four seconds later.

## Functional requirements

- A rider asks for a car with a start and a destination.
- A driver gets an offer and accepts or declines it.
- The rider sees who comes, and where the car is.
- The rider or the driver can cancel before the ride begins.

## Non-functional requirements

- Most riders have a driver within 30 seconds.
- A driver never has two rides, and a ride never has two drivers.
- A ride that was asked for is never forgotten, although a server dies.
- One city that is down does not stop the others.

Arithmetic: 300,000 drivers every 4 seconds are 75,000 positions a second. The
riders ask 100 times a second. So there are 750 positions for each request, and each
position is worthless after four seconds. The two need different stores.

## Core entities

```mermaid
erDiagram
  RIDE ||--o{ OFFER : "is offered in"
  DRIVER ||--o{ OFFER : gets
  DRIVER ||--o| POSITION : "was last seen at"
  RIDE {
    bigint id PK
    string state "searching, accepted, riding, done, canceled"
    bigint driver "empty while searching"
  }
  DRIVER {
    bigint id PK
    string state "off, free, offered, busy"
    timestamp until "end of the offer"
  }
  OFFER {
    bigint ride
    bigint driver
    string answer
  }
```

- **Ride:** its state, and its driver once there is one.
- **Driver:** the state decides if they can be asked. It must be exact, so it is in
  the database.
- **Offer:** which driver was asked for which ride, and the answer. Nobody is asked
  twice for one ride.
- **Position:** one place and one time for each driver, in memory only.

## API

The rider sends normal requests:

- `POST /rides` with `{key, start, destination}` returns `202 {id, state: "searching"}`. The app makes
  the key, so a second tap finds the same ride.
- `DELETE /rides/{id}` cancels, and returns 409 when the ride has begun.

The driver's app keeps one connection open, and both sides send messages over it:

- `position {latitude, longitude}` goes to the service every four seconds.
- `offer {id, start, ends}` comes to the phone.
- `accept {id}` or `decline {id}` goes back. An accept that comes too late gets the answer "over".

## Design: keep the positions in memory

```mermaid
flowchart LR
  D[Drivers] -->|"a position every 4 s"| P["Position server: memory, by cell"]
  R[Rider] -->|"who is near?"| P
  classDef new fill:#dbeafe,stroke:#2563eb
  class P new
```

1. The map is a grid of cells. Each cell has a list of the drivers in it.
2. A new position replaces the old one. If the driver left the cell, they move to the
   list of another.
3. A position older than 15 seconds does not count. The phone is off.

**Why not a database?** Postgres could take 75,000 positions a second. But it would write 12 MB to the
disk every second, for data that nobody reads again. Memory is enough, because after a restart every
driver has sent a new position within four seconds. In our test one server took 53 million positions
a second, and found the nearest 20 drivers in 14 µs.

## Design: read rings of cells until there are enough

The nearest driver may stand just across the border of the cell. So read the 8 cells around it too.

**What breaks:** a village has two free drivers in a square kilometre, and the centre has a hundred. In
the village, nine cells of 250 m found the nearest driver in only 64% of the searches.

**Fix:** if nine cells are not enough, read the next ring: the 16 cells around those. Stop when you have
10 drivers, and every cell you have not read is further away than the tenth of them.

```mermaid
flowchart LR
  A["Cell of the rider"] --> B["Ring 1: 8 cells around"]
  B --> C{"10 drivers, and no nearer one possible?"}
  C -->|no| D[Next ring]
  D --> C
  C -->|yes| E[Nearest 10]
  classDef new fill:#dbeafe,stroke:#2563eb
  class C,D new
```

**Cost:** more cells to read where drivers are few. A search took between 4 and 85 µs. See
[find what is near](../concepts/geospatial-indexes.md).

## Design: count only free drivers

**What breaks:** in the evening most drivers have a passenger. The nearest ten may all be busy, and the
search then finds nobody who can come.

**Fix:** each position carries the word "free" or "busy", and the search counts only free drivers.

**Cost:** the word is as old as the position, up to four seconds. So a driver on the list may have
just taken a ride. The offer below checks again.

## Design: near by road, not on the map

**What breaks:** a car across the river is 300 m away, and ten minutes by bridge.

**Fix:** take the nearest few by straight line. Then ask a road map service, which returns the driving
minutes for each. The driver with the fewest minutes is asked first.

| Drivers we look up by road | The best driver is among them |
| --------------------------------------- | ----------------------------- |
| 1                                       | 72 to 79%                     |
| 5                                       | 99%                           |
| 10                                      | 99.7% or more                 |

**Cost:** ten questions to that service for each ride. So take ten, and not twenty: ten
already hold the best driver for 997 of 1,000 riders.

## Design: offer the ride with one change

Sefa is a free driver, and the nearest for two riders who ask in the same moment. Each request is
handled by a matching server, the program that picks a driver. Both servers pick Sefa.

**What breaks:** each server looks whether Sefa is free, and then sends an offer. We let two servers
fight for one driver 2,000 times, and both offered in 1,997 cases.

**Fix:** a driver has a state in Postgres: off, free, offered or busy. Look and write in one
statement: set Sefa to offered, only if Sefa is free or the last offer to Sefa has ended. One server changes a row. The other changes
none, and takes its next driver.

```mermaid
flowchart LR
  M1[Matching server 1] -->|"Sefa: free to offered, ride 81"| PG[(Postgres)]
  M2[Matching server 2] -->|"Sefa: free to offered, ride 82"| PG
  PG -->|1 row| M1
  PG -->|0 rows| M2
  classDef new fill:#dbeafe,stroke:#2563eb
  class M1,M2,PG new
```

With the condition in the write, both offered in none of the 2,000. See
[check and write in one step](../concepts/atomic-check-and-set.md).

## Design: the offer reaches the phone

Every driver's app keeps one connection open, the same one that carries the positions. Many
servers share these connections. A table says which server holds which phone, and the offer goes
to that server. See [live delivery](../concepts/live-delivery.md).

The phone shows the offer for 12 seconds. The service waits 14, so a yes at the last moment still
arrives in time.

## Design: the driver says yes

**What breaks:** Sefa taps yes after 20 seconds, on a bad connection. The ride already went to
another driver.

**Fix:** the yes is one transaction. The ride becomes accepted and the driver busy, only if this
offer is still open. A late yes is refused, and the app tells the driver that the ride is gone.

**After the yes,** the rider's app gets the driver's position every four seconds over a connection
of its own. If one side cancels, one transaction ends the ride and sets the driver to free again.

No driver ever had two rides in our test, and no ride had two drivers, also while we killed the
servers.

> **A good place to stop the first time.** A rider now gets the nearest free driver, and nobody is given
> away twice. Try the first questions of the [drill](../quizzes/ride-matching.md).
> The deep dives below are about a dead server, a busy hour, and an empty map.

## Deep dive: the server dies between two drivers

A server offers ride 81 to Sefa and will ask the next driver after 14 seconds.
Then the server dies.

```mermaid
sequenceDiagram
  participant S as Server 1
  participant P as Postgres
  participant T as Server 2
  S->>P: offer 81 to Sefa, look again in 14 s
  Note over S: dies
  Note over P: 14 s pass, Sefa is free again
  T->>P: which rides need a look?
  P->>T: ride 81
  T->>P: offer 81 to Kiri, look again in 14 s
```

- **What breaks:** the end of the offer frees Sefa. But the one who wanted to ask the
  next driver is gone. With a timer in the server, 1,542 of 6,000 rides stayed in
  "searching" forever.
- **Fix:** the ride gets a new field, the time of its next look. Every server asks for rides whose
  time has come. An offer that ended, a no and a dead server are then the same case.
- **Cost:** one more index, and a question to the database all the time.

> **Common mistake:** storing the end of the offer with the driver only. The driver is
> free again, and the rider waits forever.

## Deep dive: a frozen server comes back

Server 1 took ride 81 and then froze. Server 2 went on with the ride. Now server 1 wakes up.

- **What breaks:** it still thinks that ride 81 is its own, and offers it to one more driver.
- **Fix:** the ride counts its turns. A server that takes the ride raises the number, and may only write
  while the number is still its own. The late write changes nothing.
- **Cost:** one number in the row, and one more condition in each write.

## Deep dive: the busy hour

The drivers can just serve everyone who asks. Each request takes its nearest driver at
once, and the next rider finds that driver gone.

- **What breaks:** the best choice for each rider is not the best for all. Ana has two cars near her,
  and takes the one that is 10 seconds closer. It was the only car near Ben, who now waits ten
  minutes.
- **Fix:** one process for the area collects the requests of two seconds, and plans
  all riders and drivers together.
- **Cost:** two seconds more for everybody, so do it only where riders want the same
  drivers.

We simulated an hour with 704 riders, and 150 drivers who could just serve them:

| How drivers are given out            | Mean wait | Served, of 704 |
| ------------------------------------ | --------- | -------------- |
| Each rider takes the nearest at once | 630 s     | 558            |
| Every 2 s, least waiting in total    | 329 s     | 674            |

The wait ends when the car arrives. Riders who got no car are not in the mean.

## Deep dive: who loses when you plan together?

A rider at the edge can be passed over again and again. So limit how often that may
happen to one person. We did not build that limit.

Planning also needs enough cars. After a concert there are far too few, and it changes almost
nothing. Those people need an honest line. See [waiting room](../concepts/waiting-room.md).

## Deep dive: one city goes down

Riders in one city never need a driver in another.

- **What breaks:** with one Postgres for the world, one failure stops every ride everywhere.
- **Fix:** give each city its own position servers, matching servers and Postgres. A small city
  can share with its neighbours.
- **Cost:** more databases to look after.

## Deep dive: the map is empty

The position server of a city restarts. For a moment it knows no driver. 40 riders ask
and read "no cars near you".

- **What breaks:** "nobody is there" and "I do not know yet" look the same.
- **Fix:** the server knows when it started. Until every driver had time to send once,
  its answer is "not ready", and the rides stay in "searching".
- **Cost:** up to four seconds. After two seconds only 48% of the riders would get
  the same driver as from a full map, so the wait is worth it.

A second server with the same positions would avoid the wait. We did not build one.

## Other designs that work

- **Ask three drivers at once.** The rider gets a yes faster, and two drivers are told
  that they came too late. Pick it when many drivers say no.
- **Redis for the positions.** Pick it when several services need the map. It keeps up
  with 1.2 million positions a second, and the word "free" needs a set of its own.
- **One matching process for each area.** It holds the state of its drivers in memory
  and needs no conditional write. Pick it when you always plan in groups, and have a
  good answer for the moment when the process dies.

## Say it in a minute

"There are 750 positions for every request, and a position is worthless after four
seconds. So positions live in memory, in a grid, and drivers and rides live in
Postgres. I read rings of cells until I have the nearest ten free drivers, and ask the
road map for their minutes. The offer is one write that only works while the driver is
free. The end of the offer is stored with the driver and with the ride, so any server
can go on when one dies. A late yes is refused. In a busy hour, when the drivers can
just serve everyone, I collect two seconds of requests and plan them together. After a
concert there are too few cars, and that does not help."

Now close the page and say it yourself.

## Built and measured

We built the design and measured it on one server with 24 cores. The city, its roads
and its drivers are simulated, so the waiting times compare the methods and predict no
real city. The code, the results and the guesses the numbers proved wrong are in the
[ride matching experiment](../../../../experiments/ride-matching/).
