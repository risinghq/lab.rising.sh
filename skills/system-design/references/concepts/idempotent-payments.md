---
title: Idempotent payments and webhooks
family: writes
summary:
  A retry must return the first charge, a repeated webhook must change nothing,
  and a lost answer must not leave a customer who paid and received nothing.
---

# Idempotent payments and webhooks

An operation is idempotent when doing it twice has the same effect as doing it
once. A webhook is a request that the processor sends to your server to report a
result.

A call to an outside processor has a side effect you cannot see until it
answers, and sometimes it never answers. The client retries, the service
retries, and the processor redelivers its webhook. Each repeat must land on the
same payment, or it becomes a double charge.

## One key from the client to the processor

The example is a ticket shop. A buyer holds seats for ten minutes and then pays. While
the charge is out, the seats are marked `paying`, so nobody else can take them.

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

- **The client sends the key.** Put `Idempotency-Key` in the request contract of
  every write that has an outside effect. A retried request with the same key
  returns the first result.
- **Record before the outside call.** Write the order and its key in the
  database first, then call the processor. If you charge first and the response
  is lost, or the webhook arrives before your write, there is a charge with no
  record to attach it to.
- **Pass a stable key to the processor.** Use the order id. The processor then
  returns the first charge on every retry. If a buyer may try a second card
  after a decline, add the attempt number: a retry repeats the attempt, and a
  new card starts the next one.
- **Do not rely on the key forever.** A processor forgets old keys.
  [Stripe](https://docs.stripe.com/api/idempotent_requests) may remove one after
  24 hours, and the same key then makes a new charge. For an old payment, look
  the charge up instead of sending it again.
- **Send your own id as a reference too.** If the first answer was lost, you do
  not have the processor's id for the charge. Put your payment id in a field
  that you can search later, such as Stripe's
  [metadata](https://docs.stripe.com/search). A new charge can take a minute to
  appear in the search, so "not found" is not yet "not charged". Send the same
  key again, or wait and search again.
- **Answer while it is out.** A slow processor gets `202 paying`, and the client
  polls the order instead of retrying the charge.

## A webhook can arrive twice, late or first

The processor confirms by response or by webhook, and retries the webhook until
you answer with a 2xx code, but only for a limited time:
[three days at Stripe](https://docs.stripe.com/webhooks). After that, only your
own check finds the payment. Do all the work of a yes in one transaction: take
the seats that are in `paying` for this order, mark them `sold`, and write a
ticket for each. A repeat finds no seat in `paying`, so it changes nothing and
returns the same tickets.

Two shortcuts do not hold:

- **A unique event id alone.** It stops the same event from counting twice. The
  processor may still say the same thing in a second event, and your own call
  brings the result too. Neither of them has that id.
- **Read the state, then write.** Two servers can read `paying` at the same
  moment, and both write. Put the state in the condition of the update.

## When nobody answers

A payment can stay unknown: the call timed out and no webhook came. A reconciler
asks the processor about every order still `paying` after a timeout:

- Confirmed: complete the sale.
- Failed: give the seats back to the hold, or to the sale if the hold is over.
- Unknown for too long: cancel with the processor, then release.

The order of that last step matters. A seat released before the cancellation can
be sold to someone else while the first buyer's bank still says yes. That can
also happen when the processor cannot be reached and you release anyway. The
late yes then finds no seats for its order, and the buyer gets the money back.

## What it costs

A key for each order, and the stored events. A reconciler that polls the
processor. Seats held in `paying` for as long as a payment stays unknown.

## In the interview

Start with the case where the answer never arrives. "I store the order before
the charge and send its id as the key, so a retry cannot charge twice. If I hear
nothing, a reconciler asks the processor, and the seat stays held until I know."
