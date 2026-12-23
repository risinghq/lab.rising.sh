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
- **How long may a rider wait for a yes?** Most have a driver within 30 seconds. With
  12 seconds for each offer, that is two or three drivers.
- **May a driver hold two offers?** No. A driver has one offer or one ride.
- **What if a position is lost?** Nothing. The next one comes four seconds later.

## Functional requirements

- A rider asks for a car with a start and a destination.
- A driver gets an offer and accepts or declines it.
- The rider sees who comes, and where the car is.
- Either side can cancel before the ride begins.

## Non-functional requirements

- Most riders have a driver within 30 seconds.
- A driver never has two rides, and a ride never has two drivers.
- A ride that was asked for is never forgotten, although a server dies.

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
    string state "searching, accepted, riding, done, cancelled"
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

- `POST /rides` with `{key, start, destination}` returns `202 {id, state:
"searching"}`. The same key returns the same ride.
- `POST /offers/{id}/accept` returns 200 with the ride, or 409 when the offer is over.
- `POST /offers/{id}/decline` returns 204.
- `DELETE /rides/{id}` cancels, and returns 409 when the ride has begun.
- Positions and offers travel over one open connection of the driver's app. See
  [live delivery](../concepts/live-delivery.md).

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
4. Every phone keeps one connection open, so that we can send it an offer. Many servers
   share these connections, and a table says which server holds which phone. An offer goes
   to that server, and so does the driver's position for the rider.

We put the same positions into three stores:

| Store                               | Positions a second | One search for 20 drivers |
| ----------------------------------- | ------------------ | ------------------------- |
| Memory of the server                | 53 million         | 14 µs                     |
| Redis, with its commands for places | 1.2 million        | 99 µs                     |
| Postgres                            | 332,000            | not measured              |

Any of them takes 75,000 a second. Postgres also writes 158 bytes of log for each
position, which is 12 MB a second for data that nobody reads again. Memory is enough,
because after a restart every driver has sent a new position within four seconds.

## Design: read rings of cells until there are enough

The nearest driver may stand just across the border of the cell. So read the cells
around it too. But how many? A fixed size of cell is wrong somewhere: a village has
two free drivers in a square kilometre, and the centre has a hundred.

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

With only nine cells of 250 m and two drivers in a square kilometre, the nearest
driver was found in 64% of the searches. Rings always find them, and cost between
4 and 85 µs. See [geospatial indexes](../concepts/geospatial-indexes.md).

**Near on the map is not near by road.** A car across the river is 300 m away and ten
minutes by bridge. So take the nearest few by straight line, and ask the road map for
the minutes of each:

| Drivers asked for their minutes by road | The best driver is among them |
| --------------------------------------- | ----------------------------- |
| 1                                       | 72 to 79%                     |
| 5                                       | 99%                           |
| 10                                      | 99.7% or more                 |
| 20                                      | no better than 10             |

The map also has to know who is free. When 95% of the drivers had a passenger, 37% of
the searches for the nearest 20 found nobody free. So each position carries the word
"free" or "busy", and the rings skip busy drivers.

## Design: offer the ride with one change

```mermaid
flowchart LR
  M1[Matching server 1] -->|"Sefa: free to offered, ride 81"| PG[(Postgres)]
  M2[Matching server 2] -->|"Sefa: free to offered, ride 82"| PG
  PG -->|1 row| M1
  PG -->|0 rows| M2
  M2 -->|next driver| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class M1,M2,PG new
```

Two servers choose Sefa in the same moment. Each runs one statement: set Sefa to
offered, only if Sefa is free. One changes a row. The other changes none, and takes
its next driver.

We let two servers fight for one driver 2,000 times. When they looked first and wrote
afterwards, both offered in 1,997 cases. With the condition in the write, in none.
See [atomic check and set](../concepts/atomic-check-and-set.md).

The yes is one transaction. The ride becomes accepted and the driver busy, only if
this offer is still open. A late yes gets 409, and the app tells the driver that the
ride is gone. No driver ever had two rides, and no ride had two drivers, also while we
killed the servers.

## Deep dive: the server dies between two drivers

A server offers ride 81 to Sefa and will ask the next driver after 14 seconds. The
phone shows 12, so a yes at the last moment still arrives. Then the server dies.

```mermaid
sequenceDiagram
  participant S as Server 1
  participant P as Postgres
  participant T as Server 2
  S->>P: offer 81 to Sefa, look again in 14 s
  Note over S: dies
  Note over P: 14 s pass, Sefa is free again
  T->>P: which rides need a look?
  P->>T: ride 81, turn 5
  T->>P: offer 81 to Kiri, only as turn 5
```

- **What breaks:** the end of the offer frees Sefa. But the one who wanted to ask the
  next driver is gone. With a timer in the server, 1,542 of 6,000 rides stayed in
  "searching" forever.
- **Fix:** the ride gets a new field, the time of its next look. Every server asks for rides whose
  time has come. An offer that ended, a no and a dead server are then the same case.
- **Cost:** one more index, and a question to the database all the time.

The ride also counts its turns. A server that takes a ride raises the number, and may only
write while the number is still its own. If it freezes and comes back after another server
took over, its write changes nothing.

> **Common mistake:** storing the end of the offer with the driver only. The driver is
> free again, and the rider waits forever.

## Deep dive: the busy hour

The drivers can just serve everyone who asks. Each request takes its nearest driver at
once, and the next rider finds that driver gone.

- **What breaks:** the best choice for each rider is not the best for all. The first
  one had three cars just as near.
- **Fix:** one process for the area collects the requests of two seconds, and plans
  all riders and drivers together.
- **Cost:** two seconds more for everybody, so do it only where riders want the same
  drivers.

We simulated an hour with 704 riders, and 150 drivers who could just serve them:

| How drivers are given out            | Mean wait | Served, of 704 |
| ------------------------------------ | --------- | -------------- |
| Each rider takes the nearest at once | 630 s     | 558            |
| Every 2 s, least waiting in total    | 329 s     | 674            |
| Every 2 s, the longest waiting first | 609 s     | 564            |

The wait ends when the car arrives. Riders who got no car are not in the mean.

The shortest wait in total has a loser. A rider at the edge is passed over again and
again. To serve the longest wait first is fair, and then nearly all of the gain is
lost. So keep the plan with the least waiting, and limit how often one rider is
passed over. We did not build that limit.

And it only helps when there are enough cars. After a concert, with 2,000 riders in five
minutes, the wait was 781 s one by one and 773 s together, and each way served about 177. Those people need an honest line. See
[waiting room](../concepts/waiting-room.md).

## Deep dive: the map is empty

The position server of a city restarts. For a moment it knows no driver. 40 riders ask
and read "no cars near you".

- **What breaks:** "nobody is there" and "I do not know yet" look the same.
- **Fix:** the server knows when it started. Until every driver had time to send once,
  its answer is "not ready", and the rides stay in "searching".
- **Cost:** up to four seconds. After two seconds only 48% of the riders would get
  the same driver as from a full map, so the wait is worth it.

A second server with the same positions avoids the wait.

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

Now say it yourself in [the practice question](https://lab.rising.sh/problems/ride-matching/).

## Built and measured

We built the design and measured it on one server with 24 cores. The city, its roads
and its drivers are simulated, so the waiting times compare the methods and predict no
real city. The code, the results and the guesses the numbers proved wrong are in the
[ride matching experiment](../../../../experiments/ride-matching/).
