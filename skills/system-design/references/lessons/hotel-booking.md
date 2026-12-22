---
title: Book hotel rooms for a range of nights
summary: Sell each kind of room once for each night, take the whole stay or nothing, keep a hundred searches per booking off the database that sells, and let the hotel decide how far to overbook.
---

# Worked example: hotel booking

## The problem

A travel site sells rooms in hotels all over the world. A guest searches a
city for some nights, compares prices and books a kind of room, such as a
double, for the whole stay. The hotel says how many rooms of each kind it
sells on each night. Two guests must never get the last room of one night.

- Scale: 200,000 hotels with about 4 kinds of room, a year of nights on sale,
  1 million bookings a day and a hundred searches for each booking.
- Out of scope: payment (the guest pays at the hotel), room numbers, reviews
  and ranking, the hotel's own tools.

Four questions change the design. Ask them, then state the answer you assume:

- **Does a guest book a room or a kind of room?** A kind. The desk gives out
  room numbers on arrival, so a gap of one night in room 214 does not waste a
  room.
- **Can one stay mix kinds of room?** No. The stay is one kind for every
  night, or nothing.
- **How old may a search be?** A second. The booking checks again.
- **Does the hotel sell more rooms than it has?** It may. The hotel sets the
  number for each night.

## Functional requirements

- A guest searches a city for a range of nights and sees each kind of room
  with a room free on every night, cheapest first.
- A guest books one kind of room for the whole stay, or nothing.
- A guest cancels, and the nights go back on sale.
- A hotel sets how many rooms of each kind it sells on each night, and the
  price.

## Non-functional requirements

- No night of a kind is sold past the hotel's limit, whichever server took the
  booking.
- A search answers in under 500 ms and may be a second old.
- Searches never slow a booking down.

Arithmetic:

- 1 million bookings a day is 12 a second. A Friday evening runs at ten times
  that, about 120 a second. A hundred searches each make 12,000 searches a
  second. The searches are the load.
- One row for each kind and night is 200,000 × 4 × 365 = 292 million rows. A
  Postgres row of five integers and a date takes about 52 bytes, and its index
  entry about 22. That is about 22 GB, which fits one database.

## Core entities

```mermaid
erDiagram
  HOTEL ||--o{ ROOM_TYPE : has
  ROOM_TYPE ||--o{ INVENTORY : "one row per night"
  ROOM_TYPE ||--o{ BOOKING : "booked as"
  GUEST ||--o{ BOOKING : makes
```

- **Room type:** a kind of room in one hotel, with how many rooms it has.
- **Inventory:** one row for each kind and night, with the limit, how many are
  sold, and the price.
- **Booking:** guest, kind, first night, number of nights, and booked or
  canceled.

A guest books a kind of room, not a room number, so count each night of each
kind.

## API

- `GET /search?city=…&from=…&nights=…` returns the kinds of room with a room
  on every night, their hotel, and the price of the stay.
- `POST /bookings` takes a key, the kind, the first night and the number of
  nights. The same key returns the same booking, so a phone can send it again. It returns `201` with the booking, or `409` with the nights that are full.
- `POST /bookings/{id}/cancel` returns `200`. A second call finds the booking
  canceled and frees nothing more.
- `PUT /room-types/{id}/nights` lets the hotel set the limit and the price for
  a range of nights. A limit below the rooms already sold gets `409`. The hotel
  can close the night, but it cannot take back a booking.

The guest comes from the session, never from the body.

## Design: count each night

```mermaid
flowchart LR
  G[Guest] --> B[Booking service]
  B --> P[(Primary: inventory, bookings)]
  H[Hotel] -->|limits, prices| P
  classDef new fill:#dbeafe,stroke:#2563eb
  class P new
```

```sql
CREATE TABLE inventory (
  room_type_id integer NOT NULL,
  night date NOT NULL,
  rooms integer NOT NULL,
  sold integer NOT NULL DEFAULT 0,
  price integer NOT NULL,
  PRIMARY KEY (room_type_id, night),
  CONSTRAINT not_oversold CHECK (sold <= rooms)
);
```

`rooms` is the hotel's limit, which may be more than the rooms it has. The
CHECK is the last guard: a write that passes the limit fails, whatever the
code above it did.

## Design: book the whole stay in one statement

```mermaid
flowchart LR
  G[Guest] --> B[Booking service]
  B -->|one UPDATE for the stay| P[(Primary)]
  classDef new fill:#dbeafe,stroke:#2563eb
  class B new
```

```sql
UPDATE inventory SET sold = sold + 1
WHERE room_type_id = $1
  AND night >= $2 AND night < $2 + $3
  AND sold < rooms;
```

The statement must change one row for each night. If it changed fewer, a
night was full: the transaction rolls back, the guest holds nothing and gets a
`409`. The same transaction inserts the booking.

The tempting version reads first, then writes:

```sql
SELECT min(rooms - sold) FROM inventory WHERE …;  -- "1 left"
UPDATE inventory SET sold = sold + 1 WHERE …;      -- no condition
```

Two guests both read "1 left" before either writes, and both get the room. We
let 64 guests race for one kind with 20 rooms over 14 nights, 20 times. Read
then write, with no CHECK on the table, sold 10,651 room-nights where there
were 5,600. It oversold in all 20 rounds. With the
CHECK, the same code oversold nothing: the table refused 1,546 writes, and the
guests got an error. The one statement oversold nothing and refused nothing.

![Only a guard in the database stops the double sale](../../../../experiments/hotel-booking/charts/oversold.svg)

## Design: searches on a copy

```mermaid
flowchart LR
  G[Guest] --> S[Search service]
  G --> B[Booking service]
  S --> R[(Copy)]
  B --> P[(Primary)]
  P -->|streams changes| R
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,R new
```

A search reads the same rows as a booking: every kind of room in a city, for
every night of the stay, with a room free on each. It is far heavier than a
booking. A copy that streams every change from the primary takes the searches,
and the primary takes only bookings, cancellations and the hotel's changes.
More searches mean more copies. Each copy holds every count, so any one can
answer any search.

```sql
SELECT t.id, sum(i.price) FROM hotels h
JOIN room_types t ON t.hotel_id = h.id
JOIN inventory i ON i.room_type_id = t.id
WHERE h.city = $1 AND i.night >= $2 AND i.night < $2 + $3
GROUP BY t.id
HAVING count(*) = $3 AND min(i.rooms - i.sold) > 0;
```

`count(*)` proves that every night has a row.

The copy is a little behind. A room it shows may be gone, and the booking on
the primary finds that out and answers `409`. An old search costs a retry and
never a double sale.

We sent 500 bookings a second to the primary for 15 seconds, then added 32
connections of searches, first on the primary and then on the copy. One search
in ten booked its first result.

| Searches go to | Primary cores | Booking, 99 of 100 under | Copy behind, half / 99 of 100 |
| -------------- | ------------- | ------------------------ | ----------------------------- |
| nowhere        | 0.14          | 13 ms                    | 16 ms / 207 ms                |
| the primary    | 6.03          | 17 ms                    | 9 ms / 211 ms                 |
| the copy       | 0.35          | 16 ms                    | 8 ms / 225 ms                 |

![Searches on a copy leave the primary to bookings](../../../../experiments/hotel-booking/charts/search.svg)

The searches took six of the primary's cores. Bookings stayed fast only
because the machine had 24 and nothing else used them. In a second sitting the
searches took three cores, and 99 of 100 bookings took up to 355 ms. On the
copy, the primary went back to a third of a core in both. The copy was never a
third of a second behind. Of 6,741 bookings made from a search on the copy, none found its room
gone.

The copy answered 4,500 searches a second with 8 cores. 12,000 a second need
about 21 cores, so three such copies and one spare. Our table was 40 times
smaller than the real one, so measure again.

> **Common mistake:** calling the copy "a few seconds old". Ours, on the same
> machine, was usually 10 ms behind. Over a network add the way there. A copy
> that is seconds behind cannot keep up, and that is worth an alarm.

A cache of a few seconds in front of the copies can answer the popular
searches, such as one city for next weekend, without a query. See
[read-through caching](../concepts/read-through-caching.md) and
[replication](../concepts/replication.md).

## Deep dive: two stays that cross

Ana books Monday to Wednesday and Ben books Tuesday to Thursday, one update
for each night.

- **What breaks:** if each booking takes its nights in its own order, Ana
  holds Tuesday and waits for Wednesday while Ben holds Wednesday and waits for
  Tuesday. Postgres finds the cycle after a second and cancels one of them.
- **Fix:** take the nights in date order. Ben then starts with Tuesday, which
  Ana does not need yet, or waits on a night before taking anything Ana wants.
  With our plan the one statement above walks the index in date order.
  [Postgres does not promise that order](https://www.postgresql.org/docs/current/explicit-locking.html),
  so lock the nights first with `SELECT … ORDER BY night FOR UPDATE`, or repeat
  a booking that ends in a deadlock.
- **Cost:** one more statement in each booking.

We ran the race above with one update for each night, in a shuffled order and
in date order. Each guest retried a deadlock three times.

| Nights taken     | Booked | Deadlocks | Gave up | Booking, 99 of 100 under | Time for 20 rounds |
| ---------------- | ------ | --------- | ------- | ------------------------ | ------------------ |
| in any order     | 899    | 7,746     | 1,698   | 134 s                    | 3,824 s            |
| in date order    | 2,287  | 0         | 0       | 251 ms                   | 6.3 s              |
| in one statement | 2,280  | 0         | 0       | 194 ms                   | 5.2 s              |

![Taking the nights in date order ends the deadlocks](../../../../experiments/hotel-booking/charts/deadlocks.svg)

Twenty rounds took an hour instead of six seconds. Each deadlock waited for
Postgres to notice it, and every guest behind the cancelled one waited too. No
guest ever heard "full": every round ran to our two-minute limit, and the 20
rounds sold 1,903 of their 5,600 room-nights.

## Deep dive: selling more rooms than there are

Many guests cancel, and a few never come. A hotel that sells only its rooms
sleeps with some of them empty.

- **What breaks:** a room that a guest canceled the night before stays empty.
  If the code refuses ever to sell past the rooms, the hotel cannot fill it.
- **Fix:** the same check, with the hotel's number. The limit for a night may
  be 204 where the hotel has 200 rooms. The code never passes the limit.
- **Cost:** when all 204 come, four are sent to another hotel, which the hotel
  pays for. The owner weighs that, not the code.

We replayed every booking of one city hotel in Portugal from July 2015 to
August 2017: 78,999 bookings, of which 32,170 were canceled and 909 never came.
Half of the cancellations came 58 days or more ahead, and 996 came a day ahead
or less. We let the hotel have 200 rooms and took each booking only while
every night of it held fewer than the limit.

| Sold past the rooms | Room-nights slept | More than at 0 | Room-nights sent away |
| ------------------- | ----------------- | -------------- | --------------------- |
| 0                   | 124,756           | 0              | 0                     |
| 1%                  | 125,616           | 860            | 47                    |
| 2%                  | 126,297           | 1,541          | 232                   |
| 5%                  | 127,593           | 2,837          | 1,497                 |
| 10%                 | 128,564           | 3,808          | 4,141                 |
| 20%                 | 129,052           | 4,296          | 5,954                 |

![A little overbooking sells empty rooms; more sends guests away](../../../../experiments/hotel-booking/charts/overbooking.svg)

At 1%, the hotel filled 860 more room-nights and sent guests away for 47. At
10% it sent away more than it gained. With 180 rooms the shape is the same.
The right share depends on the night: a fair week has fewer cancellations, and
the hotel sets a lower limit for it. The code keeps the check, and the hotel
owns the number.

## Other designs that work

- **A hold, then a payment.** A site that takes the money first keeps the
  nights for ten minutes, as the
  [ticket booking lesson](ticket-booking.md) does for seats. `sold` becomes
  sold plus held, and a hold carries an end time.
- **Rows for room numbers with an exclusion constraint.** A hotel that sells
  named rooms can store each stay as a date range and let Postgres refuse two
  ranges that overlap on one room. It wastes the gaps that a count fills.
- **One shard per hotel.** Past one database, split by hotel. A stay touches
  one hotel, so a booking never crosses shards. Searches still read copies.

## Say it in a minute

"I count each kind of room for each night: the hotel's limit and how many are
sold. A booking is one UPDATE that adds one to every night of the stay where
sold is below the limit. If it changed fewer rows than nights, it rolls back
and the guest gets a 409. A CHECK on the table backs it up. The update takes
the nights in date order, so two stays that cross cannot deadlock. Searches are
a hundred times the bookings, so they read copies that stream from the
primary, a few milliseconds behind, and the booking checks again. Overbooking
is the hotel's number in the same check: a little fills canceled rooms, and
at ten percent it sends away more guests than it gains."

Now say it yourself in [the practice question](https://lab.rising.sh/practice/hotel-booking/).

## Built and measured

We built the store on Postgres 18, with a primary and a streaming copy, and
replayed a real hotel's bookings. The code, the results and the guesses the
numbers proved wrong are in the
[hotel booking experiment](../../../../experiments/hotel-booking/).
