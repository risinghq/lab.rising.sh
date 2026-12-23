---
title: Hotel booking
level: advanced
summary: Sell each kind of room once for each night, while a hundred people search for every one who books.
brief: >-
  A travel site sells rooms in hotels all over the world. A guest searches a
  city for some nights, compares prices and books a kind of room, such as a
  double, for the whole stay. The hotel says how many rooms of each kind it
  has, and may sell a few more than that. Design the search and the booking.
scale:
  - figure: 200K
    label: hotels, each with about 4 kinds of room
  - figure: 1 year
    label: of nights on sale
  - figure: 1M
    label: bookings a day, ten times the usual rate on a Friday evening
  - figure: "100"
    label: searches for every booking
  - figure: 2–7
    label: nights in a usual stay
functional:
  - Search a city for some nights and see the kinds of room with a room free on every night, with the price.
  - Book one kind of room for a range of nights, for the whole stay or not at all.
  - Cancel a booking, which frees its nights.
  - The hotel sets how many rooms of each kind it sells on each night.
nonFunctional:
  - No night of a kind is sold past the limit the hotel set, whichever server took the booking.
  - A search answers in under 500 ms. It may be a second old.
  - Searches never slow the bookings down.
  - A stay is booked whole or not at all.
outOfScope:
  - Payment. The guest pays at the hotel.
  - Room numbers. The desk gives them out on arrival.
  - Reviews, photos and ranking.
  - Tools for the hotel beyond setting the counts and prices.
concepts:
  - atomic-check-and-set
  - read-through-caching
  - replication
  - capacity-arithmetic
  - resource-apis
lesson: hotel-booking
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the site must do, in three to five short sentences. Cover what a
      guest types and gets back, what they get when one night of the stay is
      full, and what a cancellation does.
    points:
      - id: search
        required: true
        text: A search by place and dates.
        ask: A guest wants three nights in Lisbon next month. What do they type, and what do they get back?
        answer: A guest gives a city, the first night and the number of nights. They get the kinds of room with a room on every night, cheapest first.
      - id: book-stay
        required: true
        text: The whole stay, or nothing.
        ask: The guest picks a double for three nights. What do they get if the second night is gone?
        answer: The booking takes one double for every night of the stay. If one night is full, nothing is booked.
      - id: cancel
        required: true
        text: A cancellation gives the nights back.
        ask: The guest changes their mind. What happens to the nights they had?
        answer: A guest cancels a booking, and each of its nights can be sold again.
      - id: hotel-limit
        required: false
        text: The hotel decides how much to sell.
        answer: The hotel sets the number of rooms of each kind it sells on each night, and may set it above the rooms it has.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the site must work, with a number where you can. Cover what
      may never happen to the count of a night, how many searches and bookings a
      second there are, how fast a search answers, and how old its result may
      be.
    points:
      - id: never-past-limit
        required: true
        text: A rule for each night that holds on every server.
        ask: What may never happen to the count of one night, however many guests book it at once?
        answer: No night is sold past the hotel's limit. Searches may be out of date; this count may not.
        concept: atomic-check-and-set
      - id: read-heavy
        required: true
        text: Searches and bookings, in numbers.
        ask: How many searches and bookings a second on a Friday evening? Which of the two is the load?
        answer: 1 million bookings a day is about 12 a second, and 120 on a Friday evening. A hundred searches each make 12,000 searches a second. The searches are the load.
        concept: capacity-arithmetic
      - id: search-may-be-old
        required: true
        text: What may be out of date, and by how much.
        ask: How fast must a search answer? How old may its result be?
        answer: A search answers in under 500 ms and may be a second old, because the booking checks again.
      - id: bookings-first
        required: false
        text: The bookings come first.
        answer: Searches never slow a booking down. A booking is the part that earns money.
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the site must remember, and what it holds. Cover what
      exactly a guest books, how you know that one is free on a given night, and
      what a stay of three nights looks like.
    points:
      - id: room-type
        required: true
        text: A kind of room, not a room number.
        ask: Do you store room 214? What does a guest book?
        answer: "Room type: hotel, name, how many rooms. Guests book a kind, and the desk gives out room numbers on arrival."
      - id: night-row
        required: true
        text: One count for each kind and night.
        ask: How do you know if a double is free on Tuesday the 12th? What does one row hold?
        answer: "Inventory: room type, night, limit, sold, price. One row for each kind of room and night."
      - id: booking
        required: true
        text: The booking, with its range of nights.
        ask: What do you store when a guest books three nights?
        answer: "Booking: guest, room type, first night, number of nights, state (booked or canceled)."
      - id: rows-fit
        required: false
        text: The size of the counts.
        answer: 200,000 hotels × 4 kinds × 365 nights is 292 million rows of about 75 bytes with the index. That is about 22 GB, and fits one database.
        concept: capacity-arithmetic
  - kind: api
    minutes: 4
    prompt: >-
      Give the calls to search, to book and to cancel, with what goes in and
      what comes back. Say what a booking answers when the room went a second
      ago, and what a second cancel does.
    points:
      - id: search-call
        required: true
        text: A read for the search.
        ask: Which call runs a search, and what does it return?
        answer: GET /search?city=…&from=…&nights=… returns 200 with the kinds of room, their hotel and the price of the stay.
        concept: resource-apis
      - id: book-call
        required: true
        text: A booking that can be refused.
        ask: The guest books a room that went a second ago. What does your API answer?
        answer: POST /bookings takes the room type, the first night and the nights. It returns 201 with the booking, or 409 with the nights that are full.
        concept: resource-apis
      - id: cancel-call
        required: true
        text: A cancel that can come twice.
        ask: The guest taps cancel and the network drops. They tap again. What happens?
        answer: POST /bookings/{id}/cancel returns 200. A second call finds the booking canceled and frees nothing more.
      - id: limit-call
        required: false
        text: The hotel's way to set the counts.
        answer: PUT /room-types/{id}/nights takes a range of nights with a limit and a price.
  - kind: design
    title: Book the last room
    minutes: 5
    scenario: >-
      One double is left for Monday, Tuesday and Wednesday. Ana books those
      three nights, and Ben books the nights of Tuesday, Wednesday and Thursday. Their requests reach two
      servers in the same millisecond.
    prompt: >-
      Follow both bookings to the place where they meet. Say what stops them
      from both taking Tuesday, and what the one who loses has at the end.
    points:
      - id: check-in-the-write
        required: true
        text: The check and the change are one step.
        ask: Where do the two requests meet? Can both of them read "one left" on Tuesday?
        answer: One UPDATE adds one to each night only where sold is below the limit. The second request waits for the first on Tuesday's row, then finds it full and changes nothing there.
        concept: atomic-check-and-set
      - id: count-the-rows
        required: true
        text: The whole stay, or no night.
        ask: Ben's update changed Thursday but not Tuesday or Wednesday. What does he have?
        answer: The update must change one row for each night of the stay. If it changed fewer, the transaction rolls back, Ben holds nothing and gets a 409.
      - id: table-check
        required: false
        text: The table refuses a bad count.
        answer: A CHECK on the table, sold ≤ limit, refuses a write that passes the limit even if a code path forgets the condition.
        concept: atomic-check-and-set
  - kind: design
    title: Two stays that cross
    minutes: 4
    scenario: >-
      During a busy evening, the database log fills with deadlocks. Some
      bookings wait two minutes and then fail.
    prompt: >-
      Say how two bookings can end up waiting for each other. Then say what you
      change so that it cannot happen.
    points:
      - id: lock-order
        required: true
        text: Nights are locked in one order.
        ask: Ana has locked Monday and wants Tuesday. Ben has locked Tuesday and wants Monday. Why, and what stops it?
        answer: The code took each night in its own order. Every booking must take its nights from the first date on, so Ben waits on Monday and holds nothing Ana needs.
      - id: one-statement
        required: false
        text: One statement for the stay.
        answer: One UPDATE over the range of nights usually takes the rows in the order of the index, which is date order. The database does not promise it, so lock the nights in order first, or repeat a booking that ends in a deadlock.
  - kind: design
    title: Searches on a copy
    minutes: 5
    scenario: >-
      It is Friday evening. 12,000 searches a second arrive, and every booking
      takes longer than at noon.
    prompt: >-
      Say where the searches run, and what that frees. Say what happens when a
      guest books a room that the search should no longer have shown. Then say
      what you add when searches double.
    points:
      - id: copy
        required: true
        text: Searches go to a copy.
        ask: Where do the searches run, and what does that free?
        answer: Searches read a copy that streams every change from the primary. The primary only takes bookings and cancellations.
        concept: replication
      - id: copy-is-a-hint
        required: true
        text: The copy is a little behind, and the booking decides.
        ask: The copy is half a second behind. A guest books a room it showed. What happens?
        answer: The booking runs on the primary and checks the count again. If the night went in that half second, the guest gets a 409 and a new search.
      - id: more-copies
        required: true
        text: Copies grow with the searches.
        ask: Searches double next year. What do you add?
        answer: More copies. Each copy holds every count, so any copy can answer any search, and the primary does not change.
        concept: replication
      - id: cache-popular
        required: false
        text: A short cache for the popular searches.
        answer: The same city and dates come again and again. A cache of a few seconds in front of the copies answers those without a query.
        concept: read-through-caching
  - kind: deep-dive
    title: Selling more rooms than there are
    minutes: 4
    prompt: >-
      The hotel has 200 rooms. Two guests in five cancel, most of them weeks
      ahead, and a few never come. The owner asks you to sell more
      than 200. How do you build it, and how much more?
    points:
      - id: limit-not-rooms
        required: true
        text: The same check, with the hotel's number.
        ask: Which part of your design changes?
        answer: Nothing in the code. The limit on each night is a number the hotel sets, such as 204, and the check works as before.
        concept: atomic-check-and-set
      - id: walked-guests
        required: true
        text: The cost has a name.
        ask: All 204 guests come. What happens to the last four, and who decides if that is worth it?
        answer: The hotel sends them to another hotel and pays for it. The owner weighs the rooms it sells against the guests it sends away.
      - id: small-share
        required: false
        text: The gain stops fast.
        answer: Replaying a real city hotel, 1% more sold 860 more room-nights and sent 47 away. 10% sold 3,800 more and sent 4,100 away.
---

A **search service** reads copies of the counts. A **booking service** writes
the counts on the **primary**, which is the only place that says what is sold.

```mermaid
flowchart LR
  Guest --> S[Search service]
  Guest --> B[Booking service]
  S --> C[(Cache, 1 s)]
  S --> R1[(Copy 1)]
  S --> R2[(Copy 2)]
  B --> P[(Primary)]
  P -->|streams changes| R1
  P -->|streams changes| R2
  Hotel -->|limits, prices| P
```

## The counts

`inventory` has one row for each kind of room and night: the limit the hotel
set, how many are sold, and the price. A CHECK on the table keeps sold at or
below the limit.

## The booking

One statement adds one to each night of the stay where sold is below the
limit. It must change one row for each night. If it changed fewer, the
transaction rolls back and the guest gets a `409` with the full nights. The
transaction first locks the nights in date order, so two bookings that cross cannot
deadlock.

## The search

Searches read a copy that is usually some milliseconds behind the primary. A
room it shows can be gone. The booking checks again on the primary, so an old
search costs a retry and never a double sale.

## Trade-offs

- A copy is cheap and a little behind. A guest now and then books a room the
  search showed and gets a `409`. The other choice puts every search on the
  primary.
- One row for each kind and night makes the rule one statement. A very popular
  kind on a fair night becomes one hot row, and its bookings wait in turn.
- Selling past the rooms is the hotel's decision. The code only enforces the
  number it is given.
