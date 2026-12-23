---
title: Ticket booking
level: advanced
summary: Sell the seats of a sold-out concert when forty people want each one, and a bank can take minutes to answer.
brief: >-
  A concert hall sells numbered seats. A buyer picks places on a map, keeps
  them for ten minutes and pays with a card. Popular concerts open their sale
  at a set hour, and the crowd is already there. Design the part that sells
  the seats.
scale:
  - figure: 50K
    label: seats in the largest venue
  - figure: 2M
    label: people who arrive when a popular sale opens
  - figure: 20K
    label: concerts selling at the same time
  - figure: 1K
    label: tickets a minute on a quiet day
  - figure: 1–3s
    label: a usual card payment. Some take minutes, and a few get no answer
functional:
  - See a concert's seats and which ones can still be bought.
  - Keep up to eight chosen seats for ten minutes. Without a payment they can be bought again.
  - Pay by card and get one ticket for each seat.
nonFunctional:
  - One seat has one buyer, whichever server took the request.
  - Two million arrivals do not stop the sale, and loading the page first gives no advantage.
  - The map opens in under 300 ms. It may be two seconds old.
  - Our own part of a hold or a payment takes under 300 ms.
  - Every charge ends as tickets or as a refund, and no purchase is charged twice.
outOfScope:
  - Selling a ticket on to someone else.
  - Finding a concert.
  - Tools for venues, and checking tickets at the door.
  - Creating an account.
concepts:
  - holds-with-expiry
  - atomic-check-and-set
  - idempotent-payments
  - waiting-room
  - read-through-caching
  - resource-apis
lesson: ticket-booking
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the sale must do, in three to five short sentences. Cover what a
      buyer sees before choosing, what happens to chosen seats while they look
      for the card, and what a payment turns into.
    points:
      - id: see-seats
        required: true
        text: The buyer sees what is left.
        ask: A buyer opens a concert. What do they need to see before they can choose?
        answer: A buyer opens a concert and sees which seats are free, kept by someone, or gone.
      - id: keep-seats
        required: true
        text: Seats are kept for a limited time.
        ask: A buyer picks seats and then looks for their card. What happens to those seats? What if they never come back?
        answer: A buyer keeps up to eight seats for ten minutes. If the time ends without a payment, anyone can buy them.
        concept: holds-with-expiry
      - id: buy-tickets
        required: true
        text: A payment becomes tickets.
        ask: What does the buyer have at the end, and what has to happen first?
        answer: A buyer pays by card, and gets one ticket per seat when the payment succeeds.
      - id: says-no
        required: false
        text: Something is left out on purpose.
        answer: Resale, finding concerts and venue tools are another system.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the sale must work, with a number where you can. Cover what
      may never happen to a seat, how many people want each one and what happens
      to the rest, how fast the page opens, and what on it may be old.
    points:
      - id: one-buyer
        required: true
        text: A rule for each seat that holds on every server.
        ask: What may never happen to a seat, however busy the sale is?
        answer: A seat never has two buyers. This is the one place where the newest state matters more than speed.
        concept: atomic-check-and-set
      - id: crowd-size
        required: true
        text: The crowd, in numbers, and who gets in.
        ask: How many people want each seat when the sale opens? What should happen to the ones who will not get one?
        answer: 2 million people for 50,000 seats is 40 for each seat. Most will not buy, so they should wait somewhere that is not the seat database.
        concept: waiting-room
      - id: old-map
        required: true
        text: What may be out of date.
        ask: Which part of the page may be a little old, and by how much? How fast must it open?
        answer: The map may be two seconds old, which lets one copy serve everyone. It opens in under 300 ms.
      - id: money
        required: false
        text: A rule for the money.
        answer: No purchase is charged twice, and money taken without tickets goes back.
        concept: idempotent-payments
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the sale must remember, and what it holds. Cover one seat
      and its states, what ties three seats to a buyer before any money moves,
      and what you store when a first card is declined.
    points:
      - id: seat
        required: true
        text: A seat of one concert, with its state.
        ask: What do you store about one seat? Which states can it be in?
        answer: "Seat: concert, number, state (free, held, paying, sold), the order it belongs to, and until when."
      - id: order
        required: true
        text: The attempt to buy, with a deadline.
        ask: What ties three seats to one buyer before any money moves? When does it end?
        answer: "Order: buyer, seats, deadline, state. It starts when the seats are held and ends paid, expired or refunded."
        concept: holds-with-expiry
      - id: payment
        required: true
        text: The payment, apart from the order.
        ask: The first card is declined and the buyer tries another. What do you store now?
        answer: "Payment: order, attempt number, amount, the processor's id, result. A second card is a second payment of the same order."
      - id: ticket
        required: false
        text: The ticket that outlives the order.
        answer: "Ticket: seat, buyer, code. It exists only after a payment succeeds."
  - kind: api
    minutes: 5
    prompt: >-
      Give the calls to draw the map, to hold seats and to pay, and the one the
      card processor uses to reach you. For each, say what goes in and what
      comes back. Cover a seat that is gone, a bank that needs two minutes, and
      a second tap on Pay.
    points:
      - id: read-seats
        required: true
        text: A read for the map.
        ask: Which call draws the map, and what does it return?
        answer: GET /events/{id}/seats returns 200 with the state of each seat.
        concept: resource-apis
      - id: hold-seats
        required: true
        text: A hold that can be refused.
        ask: The buyer asks for two seats and one is gone. What does your API answer?
        answer: POST /events/{id}/holds takes the seat numbers. It returns 201 with the order and its deadline, or 409 with the seats that are gone.
        concept: resource-apis
      - id: slow-payment
        required: true
        text: A payment that may not have a result yet.
        ask: The bank needs two minutes. What does the pay call return, and how does the page learn the result?
        answer: POST /orders/{id}/payment returns 200 with the result, or 202 when the bank has not answered. The page then asks GET /orders/{id}.
        concept: resource-apis
      - id: webhook
        required: true
        text: A way in for the processor.
        ask: The processor has a result, and nobody is asking. How does it reach you? What if it tells you twice?
        answer: POST /payments/callback takes the processor's signed message. The same message twice returns 200 both times.
        concept: idempotent-payments
      - id: repeat-key
        required: true
        text: A key that marks a repeated payment.
        ask: The buyer taps Pay twice. How does the server know that it is one purchase?
        answer: The browser sends an Idempotency-Key, so a double tap is known to be one payment.
        concept: idempotent-payments
      - id: buyer-from-session
        required: false
        text: The buyer is not a parameter.
        answer: The server takes the buyer from the session, so nobody can pay or cancel for another person.
        concept: resource-apis
  - kind: design
    title: See what is left
    minutes: 3
    scenario: >-
      The sale opened a minute ago. 30,000 people look at the same map, and
      seats change state hundreds of times a second.
    prompt: >-
      Follow the map from the seat database to the 30,000 viewers. Say how often
      it is built, and how old it may be. Then say what happens to a buyer who
      picks a seat that is already gone.
    points:
      - id: one-copy
        required: true
        text: One copy serves every viewer.
        ask: How many times a second does the seat database build this map?
        answer: A cache keeps the finished map for one second. The database builds it once a second, and not once for each viewer.
        concept: read-through-caching
      - id: map-is-a-hint
        required: true
        text: The map does not decide anything.
        ask: A buyer picks a seat that went a second ago. What happens?
        answer: The map is a hint. The hold checks the real seat and refuses if it is gone.
  - kind: design
    title: Keep the chosen seats
    minutes: 5
    scenario: >-
      Rosa picks row F, seats 7 and 8. Iván picks seats 8 and 9. Their requests
      reach two different servers at almost the same moment.
    prompt: >-
      Follow both requests to the place where they meet. Say what stops them
      from both getting seat 8, and what the one who loses it has at the end.
      Then say what frees Rosa's seats if she never comes back.
    points:
      - id: check-and-write
        required: true
        text: The check and the write are one step.
        ask: Where do the two requests meet? Can both of them see seat 8 as free?
        answer: The database changes a seat to held only if it is free. The second request waits for the first, finds seat 8 taken and changes nothing.
        concept: atomic-check-and-set
      - id: whole-group
        required: true
        text: The whole group, or no seat.
        ask: One of them loses seat 8. What happens to the other seat they asked for, and what does their page say?
        answer: Both seats change in one transaction. Iván loses seat 8, so seat 9 stays free too, and he gets a 409 that names seat 8.
      - id: deadline-on-seat
        required: true
        text: A deadline that works without a worker.
        ask: Rosa closes her laptop. What makes her seats available again, and what if that part is down?
        answer: The seat stores when the hold ends. The next hold counts a seat past its deadline as free, so a late cleanup job blocks nobody.
        concept: holds-with-expiry
      - id: lock-order
        required: false
        text: Seats are locked in one order.
        answer: Every request locks its seats by number. Otherwise two groups can each wait for a seat of the other.
  - kind: design
    title: Take the money
    minutes: 5
    scenario: >-
      Rosa has two minutes left when she presses Pay. Her bank asks her to
      confirm on her phone, and she cannot find it.
    prompt: >-
      Say what you write before you call the processor, and who can buy the
      seats while the bank waits. Then follow the bank's yes. Say what is saved
      together, and what happens when that yes comes twice.
    points:
      - id: claim-first
        required: true
        text: The seats are safe before the charge starts.
        ask: Her ten minutes end while the bank waits. Who can buy her seats now? What did you write before you called the processor?
        answer: One transaction checks that the hold is hers and still runs, moves the seats to paying and stores the payment. The ten minutes no longer end it. Only then is the card charged.
        concept: holds-with-expiry
      - id: no-open-transaction
        required: false
        text: No transaction waits for the bank.
        answer: The transaction commits before the call, so a slow bank does not keep database locks.
      - id: sell-together
        required: true
        text: The sale is one transaction.
        ask: The bank says yes, and your server crashes in the middle of its work. What does Rosa have?
        answer: The seats become sold and the tickets are written together, so there is no sold seat without a ticket.
      - id: result-once
        required: true
        text: The second answer finds the work done.
        ask: By which routes can the bank's yes reach you? What if it comes by all of them?
        answer: The result can come from the call and from the callback. Each looks for a payment in paying, and only the first one finds it.
        concept: idempotent-payments
  - kind: design
    title: Survive the opening
    minutes: 4
    scenario: >-
      The sale opens at noon. At 11:58 there are 600,000 people on the page, and
      1.4 million more arrive in the next few minutes.
    prompt: >-
      Say how many buyers may choose seats at once, and who decides that. Say
      what the others see while they wait. Then say what stops a script that
      calls the hold endpoint directly.
    points:
      - id: measured-entry
        required: true
        text: People enter at a rate you chose.
        ask: How many buyers can choose seats at once? Where are the others, and what do they see?
        answer: A waiting room lets buyers in as fast as the hold path can work, and limits how many are inside at once. For example, 50,000 free seats at two a buyer are 25,000 orders. With 50,000 people inside, about half can get seats.
        concept: waiting-room
      - id: pass-checked
        required: true
        text: The entry cannot be skipped.
        ask: I write a script that calls your hold endpoint directly at noon. What stops me?
        answer: Each admitted buyer carries a signed pass with an end time. The booking service refuses a hold without one.
        concept: waiting-room
      - id: fair-start
        required: false
        text: A fair order before the start.
        answer: Everyone who came before noon gets a random place. People who come later join the end.
  - kind: deep-dive
    title: The bank never answers
    minutes: 4
    prompt: >-
      A payment has been open for fifteen minutes. The processor has sent no
      result, and two good seats are off sale because of it. What do you do, and
      what if the bank says yes an hour later?
    points:
      - id: ask-the-processor
        required: true
        text: Someone asks, instead of waiting.
        ask: The callback was lost on the way. How do you ever learn the result?
        answer: A reconciler asks the processor about every open payment. Paid means sell, and declined means the seats go back to the hold.
        concept: idempotent-payments
      - id: cancel-then-release
        required: true
        text: The payment ends before the seats are free.
        ask: You give the seats to someone else, and then the bank says yes. Who has the seats, and who has the money?
        answer: At the deadline the reconciler cancels the payment at the processor, and releases the seats after that. If the processor cannot be reached, the seats go back anyway, and a late yes is refunded.
        concept: holds-with-expiry
  - kind: deep-dive
    title: Five messages, one purchase
    minutes: 3
    prompt: >-
      Rosa presses Pay twice. The first call to the processor times out, so the
      server sends it again. Then the same callback comes in two times. Follow
      each message and say what it changes.
    points:
      - id: same-key
        required: true
        text: Repeats carry the same key to the processor.
        ask: The first call timed out, but the processor did charge the card. What does your second call do?
        answer: The second tap finds the stored payment. The second call uses the key of the first, so the processor returns the first charge.
        concept: idempotent-payments
      - id: callback-receipt
        required: true
        text: A repeated callback changes nothing.
        ask: The callback arrives again an hour later. What does your code look at first, and what does it change?
        answer: The first callback sells the seats and stores a receipt in one transaction. The next one finds the receipt and stops.
        concept: idempotent-payments
  - kind: deep-dive
    title: The room is full and nobody enters
    minutes: 3
    prompt: >-
      Ten minutes into the sale, the waiting room admits nobody. The seat
      database is almost idle and half of the seats are free. What happened?
    points:
      - id: pass-ends
        required: true
        text: A pass has an end.
        ask: A buyer was let in, looked at the map and closed the page. What does the waiting room think now?
        answer: Passes were given and never returned. A pass ends when the buyer's last open order ends, or when its time is over, whichever comes first.
        concept: waiting-room
      - id: watch-the-room
        required: false
        text: A measurement that would have shown it.
        answer: Compare the people inside with the holds per second. A full room with few holds means that passes leak.
---

A **waiting room** decides who may enter, the **booking service** does the work,
and **Postgres** is the only place that says who has a seat. A **reconciler**
deals with payments that went quiet.

```mermaid
flowchart LR
  Buyer --> WR[Waiting room]
  WR -->|with a pass| S[Booking service]
  S -->|map| C[(Map cache, 1 s)]
  S -->|hold, sell| PG[(Postgres)]
  S <-->|charge, callback| P[Card processor]
  R[Reconciler] -->|ask, refund| P
  R -->|sell, release| PG
```

## The map

The cache keeps the finished map for one second, so 30,000 viewers cost the
database one read a second. A seat past its deadline is drawn as free.

## The hold

Rosa wants seats 7 and 8 of row F. One transaction locks both rows, in number
order, and changes them to `held` if each is free or past its deadline. Iván's
request for 8 and 9 waits for that lock, then sees that 8 is gone. It rolls back
and returns `409`, so seat 9 stays on sale.

## The payment

1. One transaction checks that the hold is Rosa's and still runs. It moves the
   seats to `paying` and stores the payment with its key.
2. The service calls the processor with that key. Nothing is locked meanwhile.
3. On a yes, one transaction stores the receipt, marks the seats `sold` and
   writes the tickets. On a no, the seats return to `held` with the deadline they
   had, so she can try another card.

The yes can arrive twice, from the call and from the callback. The second finds
the receipt.

## The quiet payment

The reconciler asks the processor about each open payment, once a minute. After
fifteen minutes it cancels the payment there and then releases the seats. If the
processor cannot be reached, it releases them anyway and keeps asking. A late yes
for seats that are gone becomes a refund.

## Trade-offs

- A seat in `paying` can stay off sale for fifteen minutes. The other choice is
  to let it go at ten and refund some buyers who did pay.
- One database row per seat makes the rule easy to check, and it limits how many
  holds a second one concert can take. The waiting room keeps the crowd under
  that limit.
- Everybody who came before the sale opened gets a random place, so coming early gives
  nothing. People who waited an hour will not like it, but the alternative rewards
  scripts.
