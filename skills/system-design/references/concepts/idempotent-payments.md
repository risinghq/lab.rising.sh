---
title: Idempotent payments and webhooks
family: writes
summary: A retry must return the first charge, a repeated webhook must change nothing, and a lost answer must not leave a fan charged with nothing.
---

# Idempotent payments and webhooks

A call to an outside processor has a side effect you cannot see until it
answers, and sometimes it never answers. The client retries, the service
retries, and the processor redelivers its webhook. Each repeat must land on the
same payment.

## One key from the client to the processor

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Booking service
  participant D as Database
  participant P as Processor
  C->>S: POST /orders/{id}/payment, Idempotency-Key: k1
  S->>D: create order unique per hold, record k1, seats to paying
  S->>P: charge, idempotency key = order id
  P--xS: timeout
  C->>S: retry, Idempotency-Key: k1
  S->>D: k1 exists, same order
  S->>P: charge again, same key
  P-->>S: the first charge, not a new one
```

- **The client sends the key.** Put `Idempotency-Key` in the request contract
  of every write that has an outside effect. A retried request with the same
  key returns the first result.
- **Record before the outside call.** Write the order and its key in the
  database first, then call the processor. If you charge first and the
  response is lost, or the webhook arrives before your write, there is a charge
  with no record to attach it to.
- **Pass a stable key to the processor.** Use the order id. The processor then
  returns the first charge on every retry. If a buyer may try a second card
  after a decline, add the attempt number: a retry repeats the attempt, and a
  new card starts the next one.
- **Do not rely on the key forever.** A processor forgets old keys.
  [Stripe](https://docs.stripe.com/api/idempotent_requests) may remove one after
  24 hours, and the same key then makes a new charge. For an old payment, ask
  the processor for its state instead of sending the charge again.
- **Answer while it is out.** A slow processor gets `202 paying`, and the
  client polls the order instead of retrying the charge.

## A webhook can arrive twice, late or first

The processor confirms by response or by webhook, and retries the webhook until
you answer 200. Do all the work of a yes in one transaction: take the seats that
are in `paying` for this order, mark them `sold`, and write a ticket for each. A
repeat finds no seat in `paying`, so it changes nothing and returns the same
tickets. A receipt row keyed by payment id does the same job when the transition is not naturally one-shot.

## When nobody answers

A payment can stay unknown: the call timed out and no webhook came. A
reconciler asks the processor about every order still `paying` after a
timeout:

- Confirmed: complete the sale.
- Failed: give the seats back to the hold, or to the sale if the hold is over.
- Unknown for too long: cancel with the processor, then release.

The order of that last step matters. A seat released before the cancellation can
be sold to someone else while the first buyer's bank still says yes. That can
also happen when the processor cannot be reached and you release anyway. The late
yes then finds no seats for its order, and the buyer gets the money back.

## What it costs

A key table and a receipt table, both small. A reconciler that polls the
processor. Seats held in `paying` for as long as a payment stays unknown.
