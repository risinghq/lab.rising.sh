---
title: The payment page of a shop
summary: A colleague wrote the design of a payment page. Find the sentences that lose money or charge twice.
order: 1
brief: >-
  A shop takes card payments through a card company. The company moves the money, and the shop must
  always know who paid, how much, and what went back.
scale:
  - { figure: 2 million, label: payments a day }
  - { figure: 500 a second, label: at a sale }
  - { figure: 30 seconds, label: the longest call to the card company }
concepts: [idempotent-payments, atomic-check-and-set, queues-and-retries]
questions: [payments]
sections:
  - title: A customer pays
    statements:
      - id: whole-numbers
        text: >-
          We store an amount as a whole number in the smallest unit of its currency, with the
          currency beside it.
        fine: No sum is ever rounded. It also works for yen, which have no cents.
      - id: look-first
        text: >-
          When the customer presses Pay, the server looks for a payment of that order. If there is
          none, it creates one.
        fault: >-
          Two presses can arrive at the same moment. Both look, both find nothing, and the customer
          pays twice.
        fix: >-
          Let the database allow one open or paid payment for each order. The second insert fails,
          and that server returns the first payment.
      - id: saved-before
        text: >-
          The payment is saved as "started" before the server calls the card company.
        fine: >-
          If the server dies during the call, the row is the only sign that money may have moved.
      - id: call-inside
        text: >-
          The call runs inside the database transaction. The payment and its result are then saved
          together or not at all.
        fault: >-
          A call can take 30 seconds, and all that time the transaction holds a connection. At 500
          payments a second, a slow card company leaves 15,000 transactions open. The whole shop
          stops, not only the payments.
        fix: >-
          Use two short transactions. The first saves "started", then comes the call, and the second
          saves the result.
  - title: The card company does not answer
    statements:
      - id: same-key
        text: >-
          Each payment has a key that goes with the call. When we call again for that payment, we
          send the same key.
        fine: The card company sees that it is the same payment and takes the money once.
      - id: unknown
        text: >-
          After 30 seconds of silence the payment becomes "unknown". The customer reads that we are
          checking it.
        fine: >-
          The money may have moved or not. "Failed" would invite a second payment, and "paid" would
          send goods for nothing.
      - id: only-unknown
        text: >-
          Every ten seconds a worker takes the payments that are "unknown" and asks the card company
          what happened to them.
        fault: >-
          When a server dies during the call, nobody writes "unknown". The payment stays "started"
          for ever, and no worker looks at it.
        fix: >-
          The worker also takes each payment that has been "started" for longer than a call can
          last.
      - id: own-id
        text: >-
          We also send our own payment id as a reference, so we can ask for a payment by it next
          week.
        fine: >-
          The company forgets a key after a day or so. A key that it has forgotten would start a
          new payment. A question with our reference never does.
  - title: News from the card company
    statements:
      - id: new-event
        text: >-
          The company sends each result as an event, sometimes more than once. A table accepts each
          event id once, and for each new event we write the money into the books.
        fault: >-
          The worker may have asked and written "paid" already. Then the event arrives for the
          first time, its id is new, and the same money is in the books twice.
        fix: >-
          Change the payment to "paid" only if it is still "started" or "unknown". Write the books
          in the same transaction, and only if that change found its row.
      - id: answer-after
        text: >-
          We answer an event with "200 OK" only after our transaction is saved.
        fine: If we die before that, the company gets no answer and sends the event again.
  - title: Refunds and the books
    statements:
      - id: add-refunds
        text: >-
          Before a refund, the server adds up the refunds so far. It refuses the new one if more
          would go back than was paid.
        fault: >-
          Two refunds at the same moment read the same sum. Each is allowed alone, and together
          they give back too much.
        fix: >-
          Lock the payment's row first. Then read the sum and save the refund in the same
          transaction, so the second refund waits and sees the first.
      - id: two-entries
        text: >-
          Each movement of money is two entries that sum to zero. An entry is never changed, and a
          mistake is corrected by a new pair.
        fine: The sum over all entries is always zero, and every mistake stays visible.
      - id: every-night
        text: >-
          Every night we compare our payments with the company's list. A difference that is still
          there after two days goes to a person.
        fine: >-
          A payment near midnight may be in the next day's list. After two days it is a real
          mistake, and some mistakes need a person.
---

A design that stops all five says the same thing five times: look and write in
one step. Where the two are apart, another request, another worker or a crash
fits in between.
