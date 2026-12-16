---
topic:
  title: Hotel booking
  summary: Sell each room for each night once, while people compare prices for an hour and then all book on Friday.
  group: money
  order: 2
concepts: [holds-with-expiry, atomic-check-and-set, read-through-caching]
questions:
  - id: nights
    ask: >-
      A hotel has 30 double rooms. A guest books a double room from Monday to Thursday. What do
      you count?
    options:
      - text: Room 214, which is taken from Monday to Thursday.
        why: >-
          Guests book a kind of room. Tie them to room 214, and small gaps stay empty although
          the hotel has space. The desk picks the room on arrival.
      - text: For each night, how many of the 30 double rooms are sold.
        right: true
        why: The stay needs a free room on Monday, Tuesday and Wednesday. Each night has its own count.
      - text: How many bookings the hotel has.
        why: A booking for March says nothing about a night in May.
  - id: last-room
    ask: >-
      One double room is left for each of three nights. Two guests press "book" in the same
      second. What makes sure that one of them gets all three nights?
    options:
      - text: Read the three counts, check them, then write the new ones.
        why: Both guests read "one left" before either writes. Both get the room.
      - text: >-
          One transaction that raises each count only while it is below 30, and undoes everything
          if one night fails.
        right: true
        why: >-
          The check and the change are one step for each night. The second guest fails on Monday
          and holds nothing.
      - text: Three requests, one for each night, sent at the same time.
        why: One guest can get Monday and the other Tuesday. Then neither has a stay.
  - id: deadlock
    ask: >-
      Guest A locks Monday and wants Tuesday. Guest B has locked Tuesday and wants Monday. Both
      wait. What prevents it?
    options:
      - text: A longer time limit for transactions.
        why: They wait for each other, so a longer limit only means a longer wait.
      - text: One lock for the whole hotel.
        why: It works. A guest for May then waits for a guest for December.
      - text: Every transaction locks the nights in the order of their dates.
        right: true
        why: B also begins with Monday, waits there and holds nothing that A needs.
  - id: search
    ask: >-
      For one booking, people do 500 searches such as "Lisbon, 3 nights, 2 persons". Where do
      the searches go?
    options:
      - text: To a copy that streams the changes and is a moment behind. The booking checks again.
        right: true
        why: >-
          A search may be slightly wrong, and a booking may not. The copy takes the load, and the
          real counts decide at the end.
      - text: To the same tables as the bookings, so that the results are always right.
        why: The 500 searches slow down the one booking that earns money. A result is old anyway after a minute of reading.
      - text: To a cache that keeps each search for a day.
        why: A day is too long. On a busy weekend, most results would be sold out on the next click.
  - id: overbook
    ask: >-
      On average 4 of 100 guests do not arrive. The hotel wants to sell 102 rooms where it has
      100. How do you build it?
    options:
      - text: Refuse. A system must never sell more than there is.
        why: That is the owner's decision. They know what an empty room costs, and what a hotel next door costs.
      - text: Remove the check on the count.
        why: Nothing then stops at 102, and a busy night sells 180.
      - text: Keep the same check, and make the limit a number that the hotel sets for each night.
        right: true
        why: The code still never passes the limit. The limit is 102 on a normal night, and 100 during the fair.
---
