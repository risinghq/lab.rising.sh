---
title: Take payments
summary: One charge for one order, through a card company that is slow, loses answers and tells everything three times.
source: https://lab.rising.sh/practice/payments/
started: 2026-12-14
question: payments
status: done
lesson: "Protect the effect, not the message: the statement that changes the books must itself check that they have not been changed yet."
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

The [lesson](../../skills/system-design/references/lessons/payments.md) goes
through the design step by step, with diagrams.

## Measurements

Every test ran twice on a 24-core server (AMD EPYC 7B13). The tables show the
first time. The second agreed, except where the text says so. Postgres and the
service are real. The card company is a program that we can make slow, deaf or
dead.

| Claim in our first text | Measured |
| --- | --- |
| One open payment for each order stops a second charge. | **Yes.** 0 of 1,000 orders were paid twice. Looking first let 988 through. |
| The call to the company goes between two short transactions. | **Yes.** It matters already when a call takes 200 ms. |
| An event id that is accepted once makes repeats harmless. | **Wrong.** The same result also comes under a second id. 1,000 of 1,000 payments were booked twice. |
| A state moves only along allowed steps. | **Only if the update itself checks.** Reading the state and then writing booked 1,000 of 1,000 twice. |
| A refund is refused if more would go back than was paid. | **Not for two refunds at once.** 1,000 of 1,000 went too far until the payment was locked. |
| A worker asks again about each payment without a result. | **Half.** It forgot the payments of a server that died before it could write anything. |
| When the company has forgotten the key, ask it for the state. | **Not with what we had.** Its own id was in the answer that we lost. We now send ours. |

### An open transaction during the call uses up the connections

500 payments a second, with 96 connections to Postgres:

| The call takes | Transaction | Paid | Our own part, middle | Slowest 1% |
| --- | --- | --- | --- | --- |
| 200 ms | closed during the call | 7,504 of 7,504 | 7 ms | 17 ms |
| 200 ms | open during the call | 7,504 of 7,504 | 441 ms | 863 ms |
| 1 second | closed during the call | 7,504 of 7,504 | 7 ms | 16 ms |
| 1 second | open during the call | 2,400 of 7,504 | 9.8 s | no answer |

The arithmetic says the same. 96 connections that each wait for one second can
take 96 payments a second, and no more.

![Payments that got an answer, with the call between two transactions and inside one](charts/open-transaction.svg)

### One Postgres takes four times the peak

The company answers in half a second here. The waits are our own part, with 48
connections.

| Payments a second | Paid | Middle | Slowest 1% |
| --- | --- | --- | --- |
| 500, our peak | all | 7 ms | 216 ms |
| 2,000 | all | 7 ms | 23 ms |
| 5,000 | all | 7 ms | 36 ms |
| 10,000 | all | 5.4 s | 8.4 s |

Two results changed the second time. At 500 a second, the slowest 1% waited 10
ms. At 5,000 a second, the middle wait was 0.6 seconds and the slowest 1% waited
2.3. So we count on 2,000.

### Looking first is not a rule

Each test sends two requests at the same moment, for 1,000 orders or payments.

| Two at once | The service looks, then writes | Postgres decides |
| --- | --- | --- |
| The customer presses "Pay" twice | 988 orders with two payments | 0 |
| Two refunds that are too much together | 1,000 payments | 0 |
| The same result twice, under two event ids | 1,000 booked twice | 0 |

### A forgotten key can charge twice

The company charged 500 customers, and we lost every answer. We asked again
after it had forgotten the keys.

| What the worker does | Customers charged twice |
| --- | --- |
| Sends the same key again | 500 |
| Asks for the payment with our own id first | 0 |
| Calls it refused, and the customer pays again | 500 |

### Everything fails at once, and the books agree

For 40 seconds, people paid while we killed the shop's servers 94 times. The
company lost answers, repeated events and was away for 16 seconds.

- 11,604 payments: 10,393 paid and 1,211 refused. 982 refunds.
- Nobody was charged twice, and no charge was missing from the books.
- About 4,500 payments were open at the worst moment, and 572 when the customers
  stopped. All of them had their result 19 seconds later.

Orders that arrive while the company is away make the list of open payments
grow. The worker empties it with 20 calls at once, so the number of calls at
once decides how long that takes.

### The rules are cheap

At the peak, one payment takes 0.6 to 0.7 ms of Postgres processor time. At
2,000 a second it took 0.48 ms, and 0.45 ms without the check that each movement
sums to zero. The second time, the results varied too much to show that
difference. A payment and its entries take 600 bytes. The nightly comparison of 2
million payments took 7 and 10.5 seconds and found all 61 differences that we had
planted.

### What these numbers do not show

- The card company is our own program. A real one has more ways to be strange.
- A payment is safe here when Postgres has written it to its disk. If that
  machine burns, the payment is gone. A second copy before the call is not
  built.
- The nightly list ends at midnight, and a payment at that moment can be on one
  list and not on the other. We did not test that.
- The rented server has a slow disk, about 25 MB a second. We did not try a
  better one.

## Comparison

There was no outside grading of this design. We compare the build with what our
own question, drill and concept page said before it.

The order of the steps was right: write it down, call, write the result. Every
fault came from a sentence that was true for one request and not for two.
"Accept an event once", "check the state" and "refuse a refund that is too
large" all failed when two arrived together. The texts now say which statement
in the database holds each rule.

## Lesson

Protect the effect, not the message. The same result can arrive under another
name, so the statement that changes the books must itself check that they have
not been changed yet.
