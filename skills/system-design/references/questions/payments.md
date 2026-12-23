---
title: Payments
level: advanced
summary: Take money once for each order, through a card company that sometimes does not answer.
brief: >-
  A shop takes payments by card. The card itself is handled by an outside
  company, which charges the customer and tells the shop how it went. Answers can
  be late, get lost, or come twice. The shop must never charge a customer twice,
  and must be able to say where every cent is. Design the part between the shop
  and the card company.
scale:
  - figure: 2M
    label: payments a day
  - figure: "500"
    label: payments a second when a sale begins
  - figure: 30s
    label: without an answer, and the call to the card company is given up
  - figure: "40"
    label: currencies, and some of them have no cents
functional:
  - Pay for an order once.
  - Show the customer how the payment stands.
  - Give money back, all of it or a part.
  - Tell the accountants what was paid, returned and owed.
nonFunctional:
  - An order is never charged twice, whatever fails.
  - A payment that the card company made is never missing in the books.
  - The shop can say how each amount came about, years later.
  - If the card company is down, customers can still look at their orders.
outOfScope:
  - Storing card numbers. The card company does that.
  - Finding fraud.
  - Paying the sellers.
  - Changing one currency into another.
concepts:
  - idempotent-payments
  - queues-and-retries
  - dependency-failure
lesson: payments
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the payments part must do, in three to five short sentences.
      Cover what a customer pays for and how often, what they can see while they
      wait, and what happens to the money when an article comes back.
    points:
      - id: pay-order
        required: true
        text: What a payment belongs to.
        ask: What does a customer pay for, and how often can they do it?
        answer: A customer pays for one order, and once.
      - id: see-state
        required: true
        text: What the customer can find out.
        ask: The customer pressed the button, and nothing seems to happen. What can they see?
        answer: How the payment stands. It is in progress, paid, or refused.
      - id: money-back
        required: true
        text: The way back.
        ask: One of three articles in the order is broken. What does the shop do about the money?
        answer: It gives back the price of that article. The whole amount can go back too, but never more than was paid.
      - id: for-accountants
        required: false
        text: A use for people who never buy anything.
        answer: The accountants need a list of what was paid, returned and owed for any day.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say which mistake with the money must never happen. Say what the customer
      is told while the result is unknown. Then say what you must still be able
      to show about an amount in two years.
    points:
      - id: never-twice
        required: true
        text: The worst mistake.
        ask: Which mistake with the money must never happen, even when servers crash and calls are repeated?
        answer: An order is never charged twice.
      - id: correct-over-fast
        required: true
        text: What you give up for being right.
        ask: You do not know how a payment ended. Do you tell the customer something quickly, or something true?
        answer: Something true. A payment may say "in progress" for a minute, but it never shows a wrong result.
      - id: every-cent
        required: true
        text: Every amount can be explained later.
        ask: In two years somebody asks why a customer got 12 dollars back. What must your system be able to show?
        answer: Every movement of money with its time and its reason. Nothing is changed or deleted.
      - id: small-numbers
        required: false
        text: Sees that the load is not the problem.
        answer: 2 million a day are 23 a second, and 500 at the peak. One Postgres can do that. The hard part is being right when something fails.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 3
    prompt: >-
      Name each thing you must remember. For a payment, say how the amount is
      stored and which states it can have. Then say where the accountants look,
      and who may change what is there.
    points:
      - id: payment
        required: true
        text: A payment, its amount, and its states.
        ask: What do you store about one payment? In which type do you keep the amount, and which states can it have?
        answer: "Payment: id, order, amount as a whole number of the smallest unit, currency, state (started, unknown, paid, refused), key, and the id at the card company."
      - id: entries
        required: true
        text: The movements of money, apart from the payment.
        ask: Where do the accountants look? Can a line there ever be changed?
        answer: "Entry: payment, account, amount, time. Entries are only added. The entries of one movement sum to zero, because money that arrives somewhere has left somewhere."
      - id: stored-event
        required: false
        text: What the card company has told us.
        answer: "Event: the card company's id for it, the payment, the content and the time. The id is unique."
        concept: idempotent-payments
  - kind: api
    minutes: 4
    prompt: >-
      Give the call that starts a payment, with what goes in and what comes
      back. Say what it returns on the second press, what it returns while
      nobody knows the result, and how the page learns the result.
    points:
      - id: pay-call
        required: true
        text: The call that pays, and its repeat.
        ask: Which call starts a payment? The customer presses the button twice. What does the second call return?
        answer: POST /payments with the order and a key. The same key returns the same payment, and starts nothing new.
        concept: idempotent-payments
      - id: no-result-yet
        required: true
        text: What comes back while nobody knows the result.
        ask: The card company has not answered yet. What does your call return, and how does the page learn the result?
        answer: 202 with the state "in progress". The page asks GET /payments/{id} until there is a result.
        concept: resource-apis
      - id: refund-call
        required: false
        text: Giving back is its own call with its own key.
        answer: POST /payments/{id}/refunds with an amount and a key. It returns 409 if more would go back than was paid, also when two refunds arrive at the same moment.
        concept: resource-apis
  - kind: design
    title: Pay for an order
    minutes: 6
    scenario: >-
      Nadia pays 40 dollars for order 812. She presses the button twice, and the
      server that handles the first press may crash at any moment.
    prompt: >-
      Follow both presses, which reach two servers at once. Say what you write
      before you call the card company. Then let the server crash during the
      call, and say how another one goes on without a second charge.
    points:
      - id: one-for-order
        required: true
        text: Two presses make one payment.
        ask: Both presses reach you at the same time, on two servers. How do you end up with one payment?
        answer: The database allows one open or paid payment for each order. The second insert fails, and that server returns the payment of the first.
        concept: idempotent-payments
      - id: write-before-call
        required: true
        text: The payment is stored before the card company is called.
        ask: The server crashes while the card company is charging the card. What do you find in your database afterwards?
        answer: The payment was stored as "started" before the call. So there is a trace, and another server can find out what happened.
        concept: idempotent-payments
      - id: key-to-company
        required: true
        text: The card company can recognise a repeat.
        ask: Another server picks up this payment and calls the card company again. Why is Nadia not charged a second time?
        answer: Each call has the same key, the id of the stored payment. The card company returns the first result for a key that it knows.
        concept: idempotent-payments
      - id: no-open-transaction
        required: false
        text: The database does not wait for the card company.
        answer: The call happens between two short transactions. A call inside one would hold a lock and a connection all that time, and with 500 payments a second the connections run out even when each call takes a second.
  - kind: design
    title: Hear how it ended
    minutes: 5
    scenario: >-
      The card company also calls your server when something happens to a payment.
      For payment 77 the message "paid" comes three times. For payment 78 it
      comes before the answer to your own call.
    prompt: >-
      Follow one message from its arrival to the changed payment. Say when you
      answer the card company, what the second and third copy do, and what
      happens when an older answer comes after a newer one.
    points:
      - id: store-then-answer
        required: true
        text: A message is kept before you say thank you.
        ask: Your server gets the message and crashes. The card company believes that you have it. How do you prevent that?
        answer: Check its signature, store it, and only then answer 200. Without a 200 the card company sends it again.
        concept: queues-and-retries
      - id: count-once
        required: true
        text: Three messages have the effect of one.
        ask: The message for payment 77 is there three times. What stops you from booking the money three times?
        answer: The money is booked only by the step that moves the payment from a state without a result to "paid". The second and the third find it paid and change nothing. Storing each event by its id saves work, but the card company may say the same thing in two events with different ids.
        concept: idempotent-payments
      - id: allowed-moves
        required: true
        text: The order of arrival does not matter.
        ask: Payment 78 is already "paid", and now your own call returns with an old "in progress". What happens to the state?
        answer: Nothing. A state moves only along allowed steps, such as from started to paid, and never back from paid. The update itself names the state that it expects, because a server that reads first and writes later can be overtaken.
  - kind: design
    title: Keep the books
    minutes: 4
    scenario: >-
      Nadia's 40 dollars have arrived. A week later she sends one article back
      and gets 12 dollars.
    prompt: >-
      Say what is written in the books when the 40 dollars arrive, and how the
      books and the payment stay the same if the server crashes in between. Then
      say what the books hold after the 12 dollars went back.
    points:
      - id: state-and-books
        required: true
        text: The payment and the books never disagree.
        ask: The payment turns to "paid", and then the server crashes. What do the books say?
        answer: The same. The new state and the entries are written in one transaction.
      - id: add-never-change
        required: true
        text: What a return does to the lines that are there.
        ask: The books have a line of 40 dollars. What do they have after the 12 dollars went back?
        answer: The 40 stay, and new entries of 12 are added in the other direction. The balance is the sum, 28.
      - id: two-sides
        required: false
        text: Each movement is written on two accounts.
        answer: The card company now owes us 40 more. That is +40 on its account and -40 on the account of the order. If a movement does not sum to zero, the transaction is refused.
  - kind: deep-dive
    title: Thirty seconds of silence
    minutes: 6
    prompt: >-
      Your server asks the card company for 40 dollars. After 30 seconds there is
      no answer, and the connection closes. The customer is looking at the page.
      What do you write in the database, what do you show, and what happens next?
    points:
      - id: unknown-is-a-state
        required: true
        text: Does not call it a failure.
        ask: Was the card charged? What would happen if you wrote "refused" and let the customer try again?
        answer: Nobody knows yet. The state is "unknown" and the page says "in progress". After "refused" the customer would pay a second time.
        concept: idempotent-payments
      - id: ask-again
        required: true
        text: Finds out the result without a second charge.
        ask: How do you learn what happened to these 40 dollars? Who does it when the customer has closed the page?
        answer: A worker goes through the payments without a result and calls again with the same key. That gives the true result and charges nothing new. It also takes payments that are still "started" after a minute, because a server that crashed could not write "unknown".
        concept: idempotent-payments
      - id: key-is-forgotten
        required: false
        text: Knows that a key does not live forever.
        answer: A card company may forget a key after a day. After that the same key would charge again, so the worker looks the charge up and never repeats it. We do not have the company's id for it, so every charge also carries our own payment id as a reference.
        concept: idempotent-payments
  - kind: deep-dive
    title: A hundred times too much
    minutes: 4
    prompt: >-
      The shop opens in Japan. A book costs 5,000 yen, and the first customer is
      charged 500,000. Every test was green, and all of them used dollars. What
      went wrong, and how should amounts be stored?
    points:
      - id: no-cents
        required: true
        text: Says what is different about the yen.
        ask: What does your code do with a price before it calls the card company? Is that right for every currency?
        answer: The code multiplies by 100 to get cents. The yen has no smaller unit, so 5,000 is already the right number.
      - id: number-with-currency
        required: true
        text: How an amount is stored and passed on.
        ask: What do you store, so that nobody has to guess what the number means?
        answer: A whole number of the smallest unit, always together with its currency. One table says how many digits each currency has, and only the screen uses it.
      - id: no-fractions
        required: false
        text: Keeps fractions out of money.
        answer: A floating-point number cannot hold 0.1 exactly. Many small sums then differ by a cent from the report.
  - kind: deep-dive
    title: The report does not match
    minutes: 5
    prompt: >-
      Every night the card company sends a list of all charges. Today it has three
      charges that are not "paid" in your database, and your database has one that
      is not in the list. What do you do with these four?
    points:
      - id: why-compare
        required: true
        text: Compares every night, although each step is safe.
        ask: Every call has a key and every message is stored. Why do you still need this list?
        answer: A message can be lost and our code can have a mistake. The list is the only view from the outside, so a program compares every line each night.
      - id: settle-each
        required: true
        text: Has an answer for both directions.
        ask: What could have happened to the three, and what to the one? What does the program do about each?
        answer: The three were charged and we missed the result, so they turn to paid with their entries, or the money goes back if the order is gone. The one may be in tomorrow's list, because the day ends at another hour there. After two days a person looks at it.
      - id: correct-by-adding
        required: false
        text: Repairs the books without changing them.
        answer: A correction is a new entry with a reason. The wrong one stays.
---

**Postgres** has the payments, the events and the **entries**, which are the
books. The payment service calls the **card company**. A **worker** looks after
every payment that has no result yet.

```mermaid
flowchart LR
  C[Customer] -->|pay, with key| S[Payment service]
  S -->|1. started| PG[(Postgres: payments, events, entries)]
  S -->|2. charge, same key| K[Card company]
  S -->|3. paid, and entries| PG
  K -->|events| H[Event receiver]
  H -->|store by id| PG
  W[Worker] -->|payments without a result| PG
  W -->|ask again| K
  K -->|list of the day| N[Nightly comparison]
  N --> PG
```

## A payment

The service stores the payment as "started", with its key. The database allows
only one open or paid payment for an order. Then the service calls the card
company with the id of the payment as the key, outside of any transaction. With the answer, one short
transaction sets the state and adds the entries.

If no answer comes, the state is "unknown". The customer sees "in progress". The
worker asks again with the same key until there is a result. It does the same for
a payment that has been "started" for a minute, because its server may have
crashed. After some hours, long before the card company forgets the key, the worker looks the charge up by our
payment id, which every charge carries.

## An event

The receiver checks the signature, stores the event by its id, and answers 200.
A worker then applies it. One statement moves the state and adds the entries, and
only if the payment has no result yet. So it does not matter if an event comes
late, early or three times, or if the answer to our own call was first.

## The books

Each movement is two entries that sum to zero. Entries are added and
never changed. A refund adds entries in the other direction. The balance of an
order is a sum. A refund locks the payment before it checks how much is left.
Otherwise two refunds at the same moment both see enough.

## When something fails

If the card company is down, new payments stay "in progress". When the list of those
gets too long, the shop takes no new orders for a while. Customers can still see theirs. If a server crashes, the
stored payment tells the worker where to continue. If Postgres is down, nobody
can pay, because a charge without a trace is worse than no sale. The nightly
comparison finds what all of this has missed.

## Trade-offs

- A customer may see "in progress" for a minute. The other choice is to guess.
- One Postgres is a single place that can stop all payments. A replica takes
  over, and it confirms each write before we call the card company.
- Two ways to learn a result, the answer and the event, are more code. Each of
  them fails at times.
