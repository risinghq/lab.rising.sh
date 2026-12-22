---
title: More on booking seats
summary: What to show a fan who lost a seat, how to stop one fan from holding a row, and many concerts on sale at once.
---

# More on booking seats

The [lesson](../lessons/ticket-booking.md) sells each seat once and charges each card once.
These parts are about the fans and the sales around it. Read them when the lesson is
clear, or when an interviewer has time left.

## Deep dive: after a no, show what is free now

Rosa picks two seats, and Iván has just taken one of them. She gets a 409. Her map is
up to two seconds old, and in a busy sale other seats on it are gone too.

- **What breaks:** she clicks the next seat on the old map and gets another 409. Each
  failed try is one more transaction on the busiest rows, and she gives up.
- **Fix:** the 409 carries the state of that section, read from the seat store and not
  from the cache. The page redraws the section and marks the lost seat. The same
  answer also refreshes the cached section for everyone.
- **Do not take other seats for her.** Two seats together may be all she wants. Offer
  the nearest free pair, and let her press the button.
- **Cost:** one extra read for each failed hold. Read the section, a few hundred
  seats, and not all 50,000.

## Deep dive: stop one fan from holding a whole row

A fan may hold eight seats. A reseller opens ten tabs and holds eight in each, again and
again. Nothing is sold, and the seats look gone.

- **What breaks:** the limit of eight is checked for each request. Ten requests
  pass it. Counting the fan's holds first does not help, because ten tabs can all
  count zero at the same moment.
- **Fix:** keep one row for each fan and event, with the number of seats they hold.
  The hold transaction locks that row first, checks the limit, then takes the seats.
  The second tab waits for the first and sees its count. We let ten tabs ask for four
  seats each, 200 times. With the count alone the fan got all 40 seats every time.
  With the locked row it was never more than eight.
- **Lock in one order here too:** the fan's row, then the seats by number. A release
  and the sweeper use the same order.
- **Count expired holds by the clock.** The sweeper may be late. If the limit counts a
  hold that ended a minute ago, an honest fan is refused.
- **Holding again and again** needs a second limit: the number of holds a fan may start
  in an hour.
- **Cost:** one more locked row in each hold. It stops one account, not a thousand
  accounts. For those, the waiting room gives one pass to each checked account.

## Deep dive: many concerts on sale at once

Two hundred concerts on one Friday are too many writes for one database. Put everything
of one event in one database, so a hold stays one transaction, and put the event id in
the order id, so the processor's message finds its database. "My tickets" becomes a copy
sorted by fan, a little late. This does not help one famous concert, whose fans all want
the same rows. See [a database in parts](../lessons/split-database.md). We did not build this part.

