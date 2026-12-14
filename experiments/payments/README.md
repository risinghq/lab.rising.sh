---
title: Take payments
summary: One charge for one order, through a card company that is slow, loses answers and tells everything three times.
source: ../../skills/system-design/references/questions/payments.md
started: 2026-12-14
status: building
---

## Brief

Our own interview question asks for the payments of a shop. A customer presses
"Pay", and a card company outside moves the money. That company is sometimes
slow, and sometimes it gives no answer at all.

The scale is 2 million payments a day and 500 a second during a sale. A customer
must never pay twice for one order, and the books must agree with the card
company's.

The question and its concept page describe what happens in each failure. Nobody
had tried it. This experiment builds the design and breaks it on purpose.

## Design

- A payment is written down before the card company is called. Postgres allows
  one open or paid payment for each order.
- No transaction is open during the call.
- Every call carries the payment's id twice: as the key that stops a second
  charge, and as a reference that we can look up after the key is forgotten.
- A payment without an answer is "unknown". A worker asks again with the same
  key. It does the same for a payment that is still "started" after a minute,
  because a server that died could not write "unknown".
- The state changes and the books are written in one statement, and only from a
  state that has no result yet. So it does not matter who brings the result, or
  how often.
- The books are only added to. Postgres refuses a movement that does not sum to
  zero.
- Every night the company's list is compared with the books.

## Build

`src/` is the service:

- `schema.sql`: the payments, the refunds, the events, the books, and the rules
  that Postgres itself enforces.
- `payments.ts`: every change of a payment or a refund.
- `pay.ts`: the call to the card company, and the worker that asks again.
- `events.ts`: what the company tells us on its own. An event is stored first
  and applied later.
- `nightly.ts`: the comparison with the company's list.
- `company.ts`: what we need from a card company.

The card company is a server in `bench/`. It takes as long as we say, loses
answers, refuses cards, repeats its events, forgets keys and goes away.

`bun run measure` starts a Postgres of its own, runs every test in `bench/`, and
writes `results.json` and the charts. It needs Linux and Postgres 18.

```sh
cd experiments/payments
bun run measure
```
