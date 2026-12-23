---
title: Notifications
level: intermediate
summary: Send mails, texts and pushes for a whole company through providers that are slow, limited and sometimes down.
brief: >-
  A shop has many teams, and each of them wants to tell customers something. An
  order was placed. Here is the code to sign in. Somebody liked your photo. Here
  is the newsletter. One service sends all of it, by mail, text message and push.
  The sending itself is done by outside companies. Design the service.
scale:
  - figure: 20M
    label: messages on an average day
  - figure: 3M
    label: customers get the newsletter on Monday morning
  - figure: 1,000
    label: mails a second is the most that the mail provider takes
  - figure: 10s
    label: is how long a customer waits for a sign-in code before they ask again
functional:
  - Send one message to one customer, by mail, text or push.
  - Send one message to millions of customers.
  - Let customers choose what they get, and on which channel.
nonFunctional:
  - The team that asks for a message gets its answer in under 100 ms, whatever the provider does.
  - A sign-in code leaves within 5 seconds, also on newsletter day.
  - No accepted message is lost. The same message arrives twice only in rare cases.
  - One provider that is down stops no other channel.
outOfScope:
  - Writing the texts and translating them.
  - Running our own mail servers.
  - Measuring who opened a mail.
  - Showing messages inside the app.
concepts:
  - queues-and-retries
  - dependency-failure
  - idempotent-payments
lesson: notifications
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the service must do, in three to five short sentences. Cover one
      message to one customer and the ways to reach them, one message to
      millions, and what a customer can decide.
    points:
      - id: one-message
        required: true
        text: One message to one customer, and the channels.
        ask: A customer places an order. What should this service be able to do, and in which ways can it reach them?
        answer: Send one message to one customer, by mail, text message or push.
      - id: many-customers
        required: true
        text: One message to a great many customers.
        ask: It is Monday, and the newsletter is ready. What does the marketing team ask of the service?
        answer: To send one message to 3 million customers.
      - id: customer-chooses
        required: true
        text: What the customer can decide.
        ask: A customer is tired of these messages. What can they do?
        answer: They choose the kinds of message they want and the channel for each. A sign-in code is always sent.
      - id: send-later
        required: false
        text: A message for a later time.
        answer: A team can give a time, such as 9 o'clock where the customer lives.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the service must work, with a number where you can. Cover how
      late each kind of message may be, what the team that asks notices when a
      provider is slow, and if a lost message is worse than a second one.
    points:
      - id: urgent-and-patient
        required: true
        text: Different times for different kinds.
        ask: A sign-in code and a newsletter both go through your service. How late may each of them be?
        answer: A code leaves within 5 seconds. A newsletter may take two hours.
      - id: caller-is-fast
        required: true
        text: The team that asks does not wait for the provider.
        ask: The mail provider needs 20 seconds today. What does the page that takes the order notice?
        answer: Nothing. The service accepts the message in under 100 ms and sends it afterwards.
      - id: lost-or-twice
        required: true
        text: What is worse, a lost message or a second one.
        ask: After a crash you may not know if a message went out. Would you rather lose it or send it twice?
        answer: Twice. No accepted message is lost, and a second copy is rare but allowed.
        concept: queues-and-retries
      - id: newsletter-time
        required: false
        text: The time that the newsletter takes.
        answer: 3 million mails at 1,000 a second take 50 minutes. Nothing that we build makes it shorter, because the provider sets the limit.
        concept: capacity-arithmetic
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the service must remember, and what it holds. Cover the
      record you open when a customer says that nothing came, and what you look
      up before you send.
    points:
      - id: message
        required: true
        text: A message, and how far it got.
        ask: A customer says that the mail never came. Which record do you open, and what is in it?
        answer: "Message: id, customer, kind, channel, template and its values, state (waiting, sent, failed), tries, time of the next try."
      - id: choice
        required: true
        text: What each customer wants.
        ask: Where do you look before you send something to a customer?
        answer: "Choice: customer, kind of message, channel, on or off. Address: customer, channel, and the mail address, number or phone."
  - kind: api
    minutes: 4
    prompt: >-
      Give the call another team makes to send one message, with what goes in
      and what comes back. Say what the answer promises, and what happens when
      the same call comes again.
    points:
      - id: send-call
        required: true
        text: The call that sends one message, with its answer.
        ask: Another team wants to send a message. Which call do they make, and what does the answer promise?
        answer: POST /messages with the customer, the kind and the values. It returns 202 with an id, which means accepted and not yet sent.
        concept: resource-apis
      - id: same-request
        required: true
        text: A repeated call makes no second message.
        ask: The other team's server gets no answer and calls again. How many messages does the customer get?
        answer: One. The call has a key, such as "order 5120 confirmed", and the same key returns the same message.
        concept: idempotent-payments
      - id: send-to-many
        required: false
        text: A call for millions is a call of its own.
        answer: POST /campaigns with a template and a group of customers. The service works out the list, so no team sends 3 million calls.
        concept: resource-apis
  - kind: design
    title: Confirm an order
    minutes: 5
    scenario: >-
      Dilek places an order at the shop and expects a mail. The mail provider
      needs 20 seconds for each call this morning.
    prompt: >-
      Follow the mail from the order to the provider. Say what makes sure that
      it is sent if the server crashes, who waits the 20 seconds, and when the
      work counts as done. Then say what a text message has to wait for.
    points:
      - id: order-and-job
        required: true
        text: The order and the wish to send are stored together.
        ask: The order is saved, and then the server crashes. Does Dilek still get her mail? What makes sure of it?
        answer: The order and a job for the mail are written in one transaction. Either both exist or none.
        concept: queues-and-retries
      - id: worker-sends
        required: true
        text: Somebody else talks to the provider.
        ask: Who waits these 20 seconds? What does Dilek see in the meantime?
        answer: A worker takes the job and calls the provider. Dilek has seen her order long before.
        concept: queues-and-retries
      - id: done-after-yes
        required: true
        text: When a job is finished.
        ask: The worker dies in the middle of the call. What happens to the mail, and why?
        answer: The worker marks the job as done only after the provider said yes. Until then the job is only lent to it, and it returns to the queue after a minute.
        concept: queues-and-retries
      - id: one-queue-per-channel
        required: true
        text: A slow mail provider does not slow the texts.
        ask: The workers can have 100 calls open, and each mail takes 20 seconds. A text message is next. When does it leave?
        answer: At once, because each channel has its own queue and its own places for open calls. With shared places, mails fill all 100, and the text messages stand behind them.
        concept: dependency-failure
  - kind: design
    title: A code on newsletter day
    minutes: 5
    scenario: >-
      It is Monday at 9. The newsletter for 3 million customers went into the
      queue a minute ago. Tomasz wants to sign in and waits for his code by mail.
    prompt: >-
      Work out how long Tomasz waits if his code goes to the end of the queue.
      Say how it gets past the newsletter. Then say how you share the 1,000
      mails a second the provider takes.
    points:
      - id: own-queue
        required: true
        text: Tomasz does not stand behind the newsletter.
        ask: How many mails are in front of his code, and how long is that? How does he get past them?
        answer: 3 million mails at 1,000 a second are 50 minutes. Codes have their own queue with their own workers, which the newsletter cannot fill.
        concept: queues-and-retries
      - id: keep-some-rate
        required: true
        text: The provider's limit is shared on purpose.
        ask: The provider takes 1,000 mails a second from all of you together. What if the newsletter uses every one of them?
        answer: All mails take from one shared bucket. The newsletter may take only while some of it is left over, so a code always finds room, and the newsletter gets what nobody else needs.
        concept: token-bucket
      - id: old-code
        required: false
        text: A code that is too late is not sent.
        answer: The job has an end time. After 5 minutes the code is useless, and the worker drops it.
  - kind: design
    title: Respect a choice
    minutes: 3
    scenario: >-
      Tomasz turns the newsletter off at 9:10. His copy is somewhere in the
      queue, and the workers will reach it at 9:40.
    prompt: >-
      Follow his copy from the queue to the provider. Say when you look at what
      he has chosen. Then say what happens to a sign-in code when he has turned
      everything off.
    points:
      - id: check-before-sending
        required: true
        text: The moment at which the choice is read.
        ask: His name was put on the list at 9:00. At which moment do you look at what he wants?
        answer: The worker reads his choice just before it sends. A check when the list is made would be 40 minutes old.
      - id: some-always-go
        required: true
        text: Not every kind can be turned off.
        ask: He has turned everything off, and then he wants to sign in. What happens?
        answer: The kind of the message decides. Codes and receipts are always sent, and the rest only if he wants it.
      - id: dead-address
        required: false
        text: Stops writing to an address that does not exist.
        answer: The provider reports a mail that came back. The service marks the address and sends nothing more to it.
  - kind: deep-dive
    title: Two mails for one order
    minutes: 5
    prompt: >-
      A worker sends the mail for order 5120. The provider accepts it. The worker
      dies before it can mark the job as done. A minute later another worker
      takes the job. What does the customer get, and can you prevent it?
    points:
      - id: cannot-know
        required: true
        text: Says what the second worker can see.
        ask: What does the second worker know about the first try? What would happen if it did nothing?
        answer: The job looks as if it was never sent. Sending may make two mails, and not sending may lose the only one. So it sends.
        concept: queues-and-retries
      - id: same-id-to-provider
        required: true
        text: Lets the provider see that it is the same mail.
        ask: Only the provider knows that the first mail went out. How can it recognise the second try?
        answer: Every try sends the id of the job along. A provider that keeps such ids answers yes and sends nothing.
        concept: idempotent-payments
      - id: honest-limit
        required: false
        text: Says what is left when the provider cannot do this.
        answer: Then a second mail stays possible. For a receipt that is acceptable, and better than none.
  - kind: deep-dive
    title: The provider is back, and falls again
    minutes: 5
    prompt: >-
      The company that sends your text messages is down for two minutes. 40,000
      jobs fail, and each one tries again after exactly 10 seconds. The company
      comes back, and goes down again at once. Why, and what do you change?
    points:
      - id: all-together
        required: true
        text: Says what the company sees.
        ask: What arrives there at the moment when it is back? Why does it not get better by itself?
        answer: All 40,000 jobs arrive within the same seconds, and after each failure they come again together.
        concept: dependency-failure
      - id: spread-out
        required: true
        text: The waiting times grow and differ.
        ask: How would you choose the time of the next try, for one job and for all of them?
        answer: The wait doubles after each failure, and a random part is added. So the tries spread out.
        concept: dependency-failure
      - id: limit-the-return
        required: true
        text: Holds the whole service to a rate that the company can take.
        ask: The tries are spread out now. 40,000 messages still wait, and the company takes 2,000 a second. What keeps you below that?
        answer: A shared limit for all workers. Without it, the jobs that waited still arrive faster than the company can take them. When we built it, the company fell twice more with growing, random waits, and never with the limit.
        concept: token-bucket
      - id: stop-calling
        required: false
        text: Stops trying while nobody answers.
        answer: After many failures in a row the workers send nothing for a while and then try with one message. The rest starts when that one works, and no job used up its tries in the meantime.
        concept: dependency-failure
      - id: give-up
        required: false
        text: Some jobs will never work.
        answer: A wrong telephone number fails every time, and the answer says so. That job goes at once to a separate list that a person looks at. Other jobs end when they are too old, because a count of tries would throw good messages away while the company is down.
        concept: queues-and-retries
  - kind: deep-dive
    title: Three hundred likes
    minutes: 4
    prompt: >-
      A customer's photo is popular. 300 people like it within ten minutes, and
      the phone in the customer's pocket buzzes 300 times. What do you send
      instead, and how does it work?
    points:
      - id: one-for-many
        required: true
        text: Many events become one message.
        ask: What would the customer like to read after these ten minutes?
        answer: Two or three pushes in place of 300, for example "Ana and 119 others liked your photo".
      - id: wait-and-count
        required: true
        text: What happens to the second like.
        ask: The first like arrives, and then the second one. What does the service do with each of them?
        answer: The first like makes a job that is due in a few minutes. The next ones find that job for the same photo and only raise its count. When a worker takes the job, it is closed, and a later like starts a new one.
        concept: queues-and-retries
      - id: first-at-once
        required: false
        text: A single like does not wait.
        answer: Send the first like at once and collect from the second one on. So a quiet photo gets its message without a delay.
---

Each team's service writes its own data and a **job** in one transaction.
**Queues** keep the kinds apart, so that a newsletter never stands in front of a
code. **Workers** check the customer's choice and call the **providers**.

```mermaid
flowchart LR
  T[Other teams] -->|POST /messages| N[Notification service]
  N -->|message and job| PG[(Postgres)]
  PG --> Q1[Codes]
  PG --> Q2[Orders, likes]
  PG --> Q3[Newsletter]
  Q1 & Q2 & Q3 --> W[Workers of each queue]
  W -->|choice| PG
  W -->|shared limits| R[(Redis: counters)]
  W -->|id of the job| P[Mail, text and push providers]
```

## One message

The service stores the message, answers 202, and is done in a few milliseconds.
Each kind may hold only so many calls to a provider open, so slow mails never use
up the places that codes need. A worker borrows the job for a minute, reads the customer's choice, and calls the
provider with the id of the job. After a yes it marks the job as done. If the
worker dies, the job comes back and another worker sends the same id.

## The newsletter

One call creates a campaign. A worker goes through the customers in parts of a
thousand and makes a job for each. It notes how far it got in the same
transaction as the jobs, so a crash neither skips a part nor sends it twice. The
mails leave at about 820 a second and take about an hour. Codes and orders
take from the same limit first, and the newsletter uses what is left.

## Many small events

The first like makes a job that is due after some minutes. The next ones for the
same photo find that job and only raise its count.
The job is closed when a worker takes it. A like that arrives later starts a new
job, so it is not lost.

## When something fails

If a provider is down, its workers stop and try one message from time to time.
The jobs wait, and the other channels do not notice. When the provider is back,
the shared limit keeps the jobs that waited from pushing it over again. A job
goes to a list for a person when the provider says that it can never work, or
when it is too old. If the workers stop, the age of the oldest job grows, and
that is what the alarm watches. Codes should arrive within 5 seconds, so their
alarm fires at 10.

## Trade-offs

- A customer may get a message twice. To send each one at most once, we would
  have to lose some.
- A fixed part of the limit for each kind is simpler. But a burst of codes then
  waits behind its own small part, while the newsletter's part stays closed to it.
- Codes could go to a second provider when the first is down. That costs a second
  contract, and it is worth it for codes only.
