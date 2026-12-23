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

## Give the payment a name

A request can be repeated in two places, so there are two keys:

- **From the buyer to the shop.** The app makes a key and sends it as `Idempotency-Key`. The same key
  gets the same payment.
- **From the shop to the processor.** The shop makes an id for each payment, such as `7-1` for the first
  payment of order 7, and sends it with the charge. A retry sends the same id, so the processor returns
  the first charge. A second card is a new payment, `7-2`.

The example is a ticket shop. While the charge is out, the seats are marked `paying`, so nobody else can
take them.

```mermaid
sequenceDiagram
  participant C as Buyer
  participant S as Shop
  participant P as Processor
  C->>S: POST /orders/7/payment, key k1
  Note over S: store k1, payment 7-1, "paying"
  S->>P: charge, key 7-1
  P--xS: the answer is lost
  C->>S: again, key k1
  Note over S: k1 is known, same payment
  S->>P: charge, key 7-1
  P-->>S: the first charge, no new one
```

## Write it down before you charge

If you charge first and your server crashes, the money has moved and nothing in your database says so.
So store the payment and its key first. Then call the processor.

The call can be slow. Answer the buyer with `202 paying`, and let the app ask for the order until it is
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
`paying` for too long. It is called a reconciler.

- **Charged:** complete the sale.
- **Refused:** the seats are held for the buyer again, until the hold ends. A second card can be tried.
- **Still unknown after 15 minutes:** cancel the charge with the processor. Give the seats back when it
  confirms that.
- **The processor cannot be reached at all:** give the seats back at 15 minutes anyway, and keep asking. A
  late yes becomes a refund, if the seats are gone.

When the processor can be reached, cancel first. If you give the seats back first, somebody else can buy them, and
the first buyer's bank may still say yes. That buyer then paid for nothing and needs a refund.

> **A good place to stop the first time.** Two keys, a row before the charge, one step for the result,
> and a job for silence.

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
