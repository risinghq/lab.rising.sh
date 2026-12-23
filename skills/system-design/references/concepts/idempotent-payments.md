---
title: Charge a card once
family: writes
lesson: payments
summary:
  A retry must return the first charge, a repeated webhook must change nothing,
  and a lost answer must not leave a customer who paid and received nothing.
---

# Charge a card once

A buyer presses Pay. The card company, also called the processor, takes the money, and then the
connection breaks. Your server never hears the answer. The buyer presses Pay again.

Now the same payment can happen twice. Every step that may be repeated must therefore have the same
effect twice as once. That is called idempotent.

## The buyer presses Pay twice

The example is a ticket shop. While the charge is out, the seats are marked `paying`, so nobody else can
take them.

**Fix:** the app makes a random key when the payment page opens, and sends it with each press as
`Idempotency-Key`. The shop stores the key with the payment. When the same key comes again, it answers with
the payment it already has.

## The shop asks the processor twice

The shop sends the charge, and the answer is lost. It has to ask again.

**Fix:** the shop makes an id for each payment, such as `7-1` for the first payment of order 7. It sends
the same id each time, so the processor returns the first charge. A second card is a new payment, `7-2`.

```mermaid
sequenceDiagram
  participant S as Shop
  participant P as Processor
  Note over S: store payment 7-1, "paying"
  S->>P: charge, key 7-1
  P--xS: the answer is lost
  S->>P: charge, key 7-1
  P-->>S: the first charge, no new one
```

## Write it down before you charge

If you charge first and your server crashes, the money has moved and nothing in your database says so.
So store the payment and its key first. Then call the processor.

The call can be slow. Answer the buyer at once with status 202, which means "accepted, not finished", and let the app ask for the order until it is
done.

## The news can come twice

The processor also sends the result to your server by itself. This request is called a webhook. If you do
not answer it, the processor sends it again.

**What breaks:** each time, the shop could write a ticket.

**Fix:** one statement moves the seats from `paying` to `sold`, and the tickets are written in the same
transaction. The second webhook finds no seat in `paying`, so it changes nothing.

> **Common mistake:** storing the id of each webhook, and stopping there. The processor may say the same
> thing in a second webhook with a new id, and the answer to your own call says it as well.

## When nobody answers

The call timed out, and no webhook came. So a job asks the processor about every order that has been
`paying` for too long. It is called a reconciler. Most of the time it gets an answer:

- **Charged:** complete the sale.
- **Refused:** the buyer may try a second card, as long as [their hold on the seats](holds-with-expiry.md)
  lasts.

> **A good place to stop the first time.** Two keys, a row before the charge, one step for the result,
> and a job for silence.

## When it is still unknown

After 15 minutes the shop wants its seats back. **Cancel the charge first,** and free the seats when the
processor confirms that. In the other order, somebody else can buy the seats while the first buyer's bank
still says yes.

**If the processor cannot be reached at all,** free the seats at 15 minutes anyway, and keep asking. If a
late yes comes and the seats are gone, refund it.

## When the key is forgotten

A processor does not keep keys forever. [Stripe](https://docs.stripe.com/api/idempotent_requests) may
remove one after 24 hours, and the same key then makes a new charge.

So look an old payment up, and do not send it again. For that, send your own payment id along as a
[note that you can search](https://docs.stripe.com/search). A new charge can take a minute to appear
there, so "not found" does not yet mean "not charged".

## What it costs

One more write before each charge, and a job that asks about open payments. And seats stay blocked for as
long as a payment is unknown.

## In the interview

Start with the case where the answer never arrives. "I store the payment
before the charge and send its id as the key, so a retry cannot charge twice. If I hear
nothing, a reconciler asks the processor. After 15 minutes it cancels the charge and frees the seats."
