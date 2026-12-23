---
title: Hotel booking
summary: Sell each kind of room once for each night, take the whole stay or nothing, keep searches off the database that sells, and overbook on purpose.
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
- One row for each kind and night is 200,000 × 4 × 365 = 292 million rows. At about
  75 bytes each, they are 22 GB, which fits one database.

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

The guest books a kind of room, so the database needs no room numbers. It needs one count for
each kind and each night: how many the hotel sells, and how many are sold.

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
  limit_rooms integer NOT NULL,
  sold integer NOT NULL DEFAULT 0,
  price integer NOT NULL,
  PRIMARY KEY (room_type_id, night),
  CONSTRAINT not_oversold CHECK (sold <= limit_rooms)
);
```

`limit_rooms` is the hotel's limit, which may be more than the rooms it has. The
CHECK is the last guard: a write that passes the limit fails, whatever the
code above it did.

## Design: book the whole stay in one statement

A stay of three nights changes three rows, and it needs all three or none.

```sql
UPDATE inventory SET sold = sold + 1
WHERE room_type_id = $1
  AND night >= $2 AND night < $2 + $3
  AND sold < limit_rooms;
```

The statement must change one row for each night. If it changed fewer, a night was full. Then we
undo everything, the guest holds nothing and gets a `409`. If it changed them all, the same
transaction stores the booking.

## Design: why not read first?

The tempting version asks first, then writes:

```sql
SELECT min(limit_rooms - sold) FROM inventory WHERE …;  -- "1 left"
UPDATE inventory SET sold = sold + 1 WHERE …;      -- no condition
```

**What breaks:** two guests both read "1 left" before either writes, and both get the room. We let
64 guests race for the same rooms, 20 times. This version sold 10,651 room-nights where there
were 5,600. The single statement never sold one too many, because it checks and writes in one step.
It sold 5,271: at the end, some nights were free but no whole stay fitted into them.

The CHECK on the table also stopped every double sale, but the guest then got an error instead
of "full". So keep both: the statement for the guest, and the CHECK for the day somebody
writes other code.

## Design: find a room free on every night

A search for three nights must not show a kind that is full on one of them. So count the nights
that still have a room, and keep the kinds where all three do:

```sql
SELECT room_type_id, sum(price) AS price
FROM inventory JOIN room_type ON room_type.id = room_type_id
WHERE city = $1 AND night >= $2 AND night < $2 + 3 AND sold < limit_rooms
GROUP BY room_type_id
HAVING count(*) = 3
ORDER BY price;
```

## Design: a cancellation gives the nights back

Ana cancels her stay, and each of its nights must go back on sale. One transaction does both steps:

```sql
UPDATE booking SET state = 'canceled'
WHERE id = $1 AND guest_id = $2 AND state = 'booked'
RETURNING room_type_id, first_night, nights;

-- $3, $4 and $5 are the three values that came back
UPDATE inventory SET sold = sold - 1
WHERE room_type_id = $3 AND night >= $4 AND night < $4 + $5;
```

**What breaks:** Ana's phone loses the network, and she taps again. If the second call also took one
off `sold`, the hotel would sell a room that somebody else has.

**Fix:** the first statement changes the booking only while it is `booked`. The second call changes
no row, so it skips the nights and answers `200`.

## Design: a copy takes the searches

That search reads the same rows as a booking, and far more of them: every kind of room in the
city, for every night of the stay. And there are a hundred searches for each booking.

**What breaks:** in our test, bookings alone used 0.14 of a core. With the searches beside them,
the same database used six. Bookings wait as soon as the cores run out.

**Fix:** a second database that is a copy. The first one, the primary, sends it every change. The
copy answers the searches, and the primary only sells.

```mermaid
flowchart LR
  G[Guest] --> S[Search service]
  G --> B[Booking service]
  S --> R[(Copy)]
  B --> P[(Primary)]
  P -->|sends every change| R
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,R new
```

With the searches on the copy, the primary went back to a third of a core. It is more than 0.14,
because it also sends its changes to the copy.

**Cost:** the copy is a little behind, usually 10 to 20 ms in our test and a third of a second at worst. A room it shows may be gone. The
booking on the primary finds that out and answers `409`. So an old search costs a retry and
never a double sale.

## Design: how many copies?

One copy answered 4,500 searches a second with 8 cores. We need 12,000 at the busiest moment, so
three copies, and one spare. Each copy holds every count, so any one can answer any search. Our
table was 40 times smaller than the real one, so measure again before you buy, and check there
that a search still takes under 500 ms.

Many people search for the same city on the same weekend. A cache of half a second in front of the
copies answers those without a query. See [caching reads](../concepts/read-through-caching.md)
and [replication](../concepts/replication.md).

> **A good place to stop the first time.** Bookings are safe and searches are fast. Try the first
> questions of the [drill](../quizzes/hotel-booking.md). The deep dives below are about two stays
> that block each other, and about selling too many rooms on purpose.

## Deep dive: two stays that cross

Ana wants the nights of Monday, Tuesday and Wednesday. Ben wants Tuesday, Wednesday and
Thursday. Suppose the code books one night after another, in any order.

- **What breaks:** Ana holds Tuesday and waits for Wednesday. Ben holds Wednesday and waits for
  Tuesday. Neither can go on. This is a deadlock. Postgres notices it after a second and cancels
  one of them.
- **Fix:** everyone takes the nights in date order. Ana and Ben then meet at Tuesday first. One
  gets it, and the other waits while holding nothing that the first one needs.

| Nights taken  | Deadlocks | Time for 20 rounds |
| ------------- | --------- | ------------------ |
| in any order  | 7,746     | over an hour       |
| in date order | 0         | 6.3 s              |

## Deep dive: is one statement safe?

Our booking is one `UPDATE` for all nights. Does it take them in date order?

- **What breaks:** usually it does, but
  [Postgres does not promise it](https://www.postgresql.org/docs/current/explicit-locking.html).
  A table that has changed a lot may give the rows back in another order.
- **Fix:** first lock the nights with `SELECT … ORDER BY night FOR UPDATE`, which makes others wait
  for them. Then run the update in the same transaction. A cancellation changes several nights too, so
  it locks them the same way.
- **Cost:** one more statement for each booking.

## Deep dive: selling more rooms than there are

Many guests cancel, and a few never come. A hotel that sells only its rooms
sleeps with some of them empty.

- **What breaks:** a room that a guest canceled the night before stays empty.
  If the code refuses ever to sell past the rooms, the hotel cannot fill it.
- **Fix:** the same check, with the hotel's number. The limit for a night may
  be 204 where the hotel has 200 rooms. The code never passes the limit.
- **Cost:** when all 204 come, four are sent to another hotel, which the hotel
  pays for. The owner weighs that, not the code.

We replayed 78,999 real bookings of one city hotel in Portugal, of which 32,170 were canceled:

| Sold past the rooms | More room-nights filled | Room-nights sent away |
| ------------------- | ----------------------- | --------------------- |
| 1%                  | 860                     | 47                    |
| 5%                  | 2,837                   | 1,497                 |
| 10%                 | 3,808                   | 4,141                 |

Read the second row like this: with 5 rooms more for every 100, the hotel filled 2,837 nights that
would have stayed empty, and sent guests away for 1,497. At 10% it sent away more than it gained. The right
number changes with the night, so the hotel sets it and the code only checks it.

## Other designs that work

- **A hold, then a payment.** A site that takes the money first keeps the
  nights for ten minutes, as the
  [ticket booking lesson](ticket-booking.md) does for seats. `sold` becomes
  sold plus held, and a hold carries an end time.
- **One row for each room number.** A hotel that sells named rooms can store each stay as a range
  of dates. Postgres can refuse two ranges that overlap on one room, with a rule called an
  exclusion constraint. It wastes the gaps that a count fills.
- **One shard per hotel.** Past one database, split by hotel. A stay touches
  one hotel, so a booking never crosses shards. Searches still read copies.

## Say it in a minute

"I count each kind of room for each night: the hotel's limit and how many are
sold. A booking locks its nights in date order, so two stays that cross cannot
deadlock. Then one UPDATE adds one to every night where sold is below the limit. If it
changed fewer rows than nights, everything is undone and the guest gets a 409. A CHECK on the
table backs it up. Searches are
a hundred times the bookings, so they read copies that stream from the
primary, a few milliseconds behind, and the booking checks again. Overbooking
is the hotel's number in the same check: a little fills canceled rooms, and
at ten percent it sends away more guests than it gains."

Now close the page and say it yourself.

## Built and measured

We built the store on Postgres 18, with a primary and a streaming copy, and
replayed a real hotel's bookings. The code, the results and the guesses the
numbers proved wrong are in the
[hotel booking experiment](../../../../experiments/hotel-booking/).
