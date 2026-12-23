---
title: Payments
summary: Charge each order once, although servers crash, customers press twice and the card company stays silent.
---

# Worked example: payments for a shop

## The problem

A customer pays for an order by card. The shop does not touch the card itself. It asks
a card company over the network to charge it. That call can fail in a way that
tells you nothing: the card may be charged, or not.

- Scale: 2 million payments a day, with 500 a second at the peak.
- Out of scope: storing card numbers, fraud, paying out to sellers, and changing one currency into another.

Four questions change the design. Ask them, then state the answer you assume:

- **Which mistake is the worst?** An order that is charged twice. A slow answer is
  better than a wrong one.
- **Does the card company know a repeated call?** Yes. Each call may carry a key, and
  the same key returns the first result. It forgets a key after a day.
- **How do we learn the result?** In two ways: the answer to our call, and an event
  that the company sends to us. Either can be late, missing or repeated.
- **Can money go back?** Yes, in parts, and never more than was paid.

## Functional requirements

- A customer pays for an order, once.
- They can see whether the payment is in progress, paid or refused.
- The shop gives back all or a part of the money.

## Non-functional requirements

- No order is ever charged twice.
- No wrong result is shown. "In progress" may last a minute.
- Every amount can be explained years later.

Arithmetic: 2 million a day are 23 a second. One Postgres does the peak of 500 with
little work: less than half of one processor. The load is not the problem here. Being
right after a failure is.

## Core entities

```mermaid
erDiagram
  ORDER ||--o{ PAYMENT : "is paid by"
  PAYMENT ||--o{ REFUND : "is returned by"
  PAYMENT ||--o{ ENTRY : "is booked in"
  PAYMENT ||--o{ EVENT : "is reported by"
  PAYMENT {
    uuid id PK
    uuid key "from the page, unique"
    bigint order_id "one open or paid payment"
    bigint amount "smallest unit"
    string currency
    string state "started, unknown, paid, refused"
  }
  REFUND {
    bigint id PK
    uuid key "from the page, unique"
    bigint amount
    string state "started, done"
  }
  ENTRY {
    bigint id PK
    uuid payment_id
    string account
    bigint amount "a movement sums to zero"
  }
  EVENT {
    string id PK "from the card company"
    uuid payment_id
  }
```

- **Payment:** its key comes from the page and is unique, so a second tap finds the first
  payment. An order has one payment that is open or paid. The amount is a whole number of the smallest unit, beside its currency.
  5,000 yen are 5,000, because the yen has no cents.
- **Refund:** money that goes back, all of it or a part. One payment can have several.
- **Entry:** one movement on one account. Entries are added and never changed.
- **Event:** what the card company told us, stored before we say thank you.

## API

- `POST /payments` with `{key, order}` returns `202 {id, state: "in progress"}`. The same
  key returns the same payment.
- `GET /payments/{id}` returns the state. The page asks until there is a result.
- `POST /payments/{id}/refunds` with `{key, amount}` returns 201, or 409 when more would
  go back than is left.
- `POST /events` is for the card company. It checks the company's signature, stores the
  event and returns 200. A wrong signature gets 400.

## Design: write it down before you call

```mermaid
flowchart LR
  C[Customer] -->|pay, with key| S[Payment service]
  S -->|"1. started"| PG[(Postgres)]
  S -->|"2. charge, same key"| K[Card company]
  S -->|"3. paid, and entries"| PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class S,PG new
```

1. Store the payment as "started". The database allows one open or paid payment for
   each order.
2. Call the card company, with the id of the payment as the key.
3. Store the result and the entries in one short transaction.

**Why does the database check, and not the service?** We pressed the button twice at the
same moment, 1,000 times. A service that looked for a payment first charged 988
orders twice. With a unique index, none. See
[idempotent payments](../concepts/idempotent-payments.md).

**Why is the call outside of a transaction?** A transaction holds a connection while it
waits. Here the card company takes a second to answer:

| The call to the card company | Paid, of 7,504 | Middle wait, besides that second |
| ---------------------------- | -------------- | -------------------------------- |
| Between two transactions     | 7,504          | 7 ms                             |
| Inside one transaction       | 2,400          | 9.8 s                            |

We sent 500 payments a second over 96 connections. Each connection waits a second inside
the transaction, so at most 96 a second finish.

The "started" row comes before the call for one more reason. Whatever dies afterwards,
the row says that there is something to find out.

## Design: one step moves the state and books the money

The result can come twice: as the answer to our call, and as an event. The event itself
can come three times.

```mermaid
flowchart LR
  A[Answer to our call] --> U
  E[Event] -->|store by id| PG[(Postgres)]
  PG --> U["Set paid, only if started or unknown, and add entries"]
  U --> PG
  classDef new fill:#dbeafe,stroke:#2563eb
  class U new
```

Both go through the same statement. It moves the payment to "paid" only from a state
without a result, and adds the entries in the same transaction. The second one changes no
row and books nothing.

We sent the same news twice at the same moment for 1,000 payments:

| What protects the books             | Booked twice |
| ----------------------------------- | ------------ |
| Each event id is stored once        | 1,000        |
| Read the state, then write          | 1,000        |
| Move the state and book in one step | 0            |

> **Common mistake:** stopping at a unique event id. The company may say the same thing in
> two events, and our own call says it as well, so the guard has to sit on the state.

## Design: the books only grow

A payment row with an amount and a state answers "is this order paid?". It does not answer
"where are the 40 dollars now?". After a refund of 12, a fee and a corrected mistake, the
amount has been overwritten and nobody can say how it came about. So we keep a second table
that only grows, the ledger.

Each movement is two entries or more that sum to zero: 40 dollars leave one account and
arrive on another. The database refuses a movement with another sum. The check costs
less than a tenth of the work of a payment.

A refund of 12 dollars adds entries in the other direction, and the 40 stay. Lock the
payment before you count what is left. When two refunds came together and each looked
first, too much went back in all of 1,000 cases. With the lock, in none.

The card company may not answer when we ask for a refund. The refund is written down before the
call, with its own key. A worker asks again with that key until the answer comes, so the
money goes back once.

## Deep dive: thirty seconds of silence

Our server asks for 40 dollars. After 30 seconds there is no answer, and the connection
closes.

```mermaid
sequenceDiagram
  participant S as Payment service
  participant K as Card company
  participant W as Worker
  S->>K: charge 40, key 77
  Note over S,K: no answer
  Note over S: state unknown, the page says "in progress"
  W->>K: charge 40, key 77
  K-->>W: paid (the first charge)
  Note over W: state paid, entries added
```

- **What breaks:** if you write "refused", the customer pays again, and the first charge
  may have worked.
- **Fix:** "unknown" is a state. A worker calls again with the same key until it has a
  result. It also takes payments that are "started" for more than a minute, because a
  server that crashed wrote nothing.
- **Cost:** the customer may see "in progress" for a while. The other choice is to guess.

For 40 seconds people paid, we killed 94 servers, and the card company was away for 16 of
those seconds. About 4,500 payments were open at the worst moment, and 570 of 11,600 when the
customers stopped. 19 seconds later each one had its true result. No order was charged twice, and the books agreed with the
card company to the cent.

How fast the open payments go away matters as much as their safety. Each order that
arrives during the outage adds one, and the worker can only make so many calls at once.
Give it enough calls, and stop taking orders when the list is too long.

If Postgres itself is lost after the call, the started payment must survive. So a second
Postgres confirms each write before we call the card company. We did not build this.

## Deep dive: the key is a day old

A payment has been "unknown" since yesterday. The worker calls again with the same key.

- **What breaks:** the company has forgotten the key. To it, this is a new charge. All
  500 customers in our test paid twice.
- **Fix:** give every charge our payment id as a reference, and after some hours look the
  charge up by it. Do not repeat the call. If the charge is there, the payment is paid. If
  not, set it to refused, and the customer can pay again.
- **Cost:** a second way to ask. Its answer can be a minute behind, so it is no use right
  after the call.

> **Common mistake:** looking the charge up by the company's id. We do not have that id.
> It was in the answer that never came.

## Deep dive: the report does not match

Every night the card company sends a list of all charges. Three of them are not "paid" in
our database, and one of ours is not in the list.

- **Why compare at all?** A message gets lost, and our code can be wrong. The list is the
  only view from outside.
- **In the list, and not with us:** we missed the result. Book it, or give the money back
  when the order is gone.
- **With us, and not in the list:** their day may end at another hour. Wait for
  tomorrow's list. After two days a person looks.
- **Cost:** little. Comparing 2 million payments took about 10 seconds.

A correction is a new entry with a reason. The wrong one stays.

## Other designs that work

- **Let the card company host the payment page.** It takes the card and the waiting. You
  still need the events, the books and the nightly list.
- **A queue between the order and the charge.** The shop takes orders while the card
  company is away. The customer learns later that the card was refused.
- **A ledger as a service of its own.** Pick it when several products move money. The state
  and the entries are then in two databases, and need an outbox between them.

## Say it in a minute

"The load is small, so one Postgres does it, and a second one confirms each write. The hard part is a call that may have worked.
I store the payment as started before I call, and the call carries the payment's id as its
key. A unique index allows one open payment for each order. If no answer comes, the state is
unknown, and a worker asks again with the same key. The result can arrive as an answer or as an
event, and both use one statement that moves the state once and adds the entries in the
same transaction. Entries sum to zero and never change. When a key is too old, I look the
charge up by our own reference. And every night I compare everything with the list of the card
company."

Now say it yourself in [the practice question](https://lab.rising.sh/problems/payments/).

## Built and measured

We built the design with a card company of our own that stays silent, repeats itself and
disappears. The code, the results and the guesses the numbers proved wrong are in the
[payments experiment](../../../../experiments/payments/).
