---
topic:
  title: Payments
  summary: Take the money once, know where every cent is, and find the mistake before the customer does.
  group: money
  order: 1
concepts: [idempotent-payments, queues-and-retries, replication]
questions:
  - id: no-answer
    ask: >-
      You ask the card company to take 40 dollars. After 30 seconds there is no answer. What is
      true?
    options:
      - text: The payment failed, so the customer should try again.
        why: The money may be gone already. A second try can take it twice.
      - text: The payment worked, so send the goods.
        why: The request may never have arrived. You would send the goods for nothing.
      - text: You do not know. Ask again with the same key, and show "in progress" until you do.
        right: true
        why: >-
          The key tells the card company that it is the same payment. It answers with the first
          result and takes nothing twice.
  - id: ledger
    ask: A customer has a balance in your app. How do you store it?
    options:
      - text: One number that goes up and down.
        why: When it is wrong, nothing shows when it went wrong or why.
      - text: >-
          A list of entries that are only ever added. Each payment has two entries that sum to
          zero.
        right: true
        why: >-
          Money leaves one account and reaches another, so the sum of everything stays zero. A
          mistake is corrected by a new entry, and the old one stays visible.
      - text: One number, with a log file beside it.
        why: The two are written apart, so a crash makes them disagree. Nobody knows which is right.
  - id: cents
    ask: A test adds 0.1 and 0.2 dollars and gets 0.30000000000000004. How do you store amounts?
    options:
      - text: As a floating-point number, and round it on the screen.
        why: The error is still in the data. Over millions of entries the sums no longer match.
      - text: As a whole number of the smallest unit, with the currency.
        right: true
        why: >-
          30 cents is the whole number 30. The currency says how many decimals belong to it, and
          the yen has none.
      - text: As text, such as "0.30".
        why: The database cannot add texts, so every sum starts with a conversion that may round.
  - id: webhook
    ask: >-
      The card company calls your address to say that payment 77 worked. The same call comes
      three times, and once it comes before your own request has finished. What do you do?
    options:
      - text: Handle each call, because each one says the truth.
        why: The customer gets three parcels for one payment.
      - text: Ignore calls about payments you do not know yet.
        why: The early call is ignored, and it may have been the only one that would come.
      - text: >-
          Store each event by its id, and move the payment forward only from a state that allows
          it.
        right: true
        why: >-
          The second and third calls find the id. If the company tells you the same thing in an
          event with a new id, the payment is already "paid" and does not move. An early call
          finds the payment as "started", because you stored it before you asked.
      - text: Wait a minute before you handle any call.
        why: It makes the early call rarer, and every customer waits a minute longer.
  - id: reconcile
    ask: >-
      Everything is built well. Why do you still compare your entries with the card company's
      report each night?
    options:
      - text: It is a rule for banks, and other companies can leave it out.
        why: Any shop loses money on a payment that only one side knows about.
      - text: Two systems over a network will disagree at some point. This finds it in a day.
        right: true
        why: >-
          A lost call or a wrong fee shows up as one line that does not match. Without the
          comparison, a customer finds it first, or nobody does.
      - text: It replaces the keys and the checks during the day.
        why: It finds a double payment after the customer has paid it. The key prevents it.
---
