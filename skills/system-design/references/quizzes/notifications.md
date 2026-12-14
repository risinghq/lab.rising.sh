---
topic:
  title: Notifications
  summary: Send a login code in seconds and a newsletter to millions, over providers that sometimes fail.
  group: people
  order: 3
concepts: [queues-and-retries, dependency-failure]
questions:
  - id: in-request
    ask: >-
      A shop sends a mail after each order. The order page calls the mail provider and waits
      for it. One day the provider needs 20 seconds to answer. What do customers see?
    options:
      - text: Orders work as before, and only the mails are late.
        why: The page waits for the provider, so the customer waits too.
      - text: The order page hangs and then fails, although the order itself was fine.
        right: true
        why: >-
          The order now depends on a service it does not need. Store the order and a job for the
          mail together, and let a worker send it.
      - text: The shop sends every mail twice.
        why: It may happen later, when people try again. First the page stops answering.
  - id: urgent
    ask: >-
      Marketing sends a newsletter to 3 million people. The workers send 1,000 a second. A
      person waits for a login code in the same queue. How long?
    options:
      - text: Up to 50 minutes. Codes need a queue and workers of their own.
        right: true
        why: 3,000,000 ÷ 1,000 is 3,000 seconds. A separate queue keeps the code at seconds.
      - text: A moment, because the code is a small message.
        why: The size does not matter. The queue hands out jobs in the order they came.
      - text: Up to 5 minutes, so double the workers.
        why: 3,000,000 ÷ 1,000 is 3,000 seconds. Twice the workers still means 25 minutes.
  - id: twice
    ask: >-
      A worker sends a push message and dies before it marks the job as done. The job comes
      back. What can you promise?
    options:
      - text: Exactly one message, if the queue is a good one.
        why: >-
          The queue cannot see that the message went out. It only knows that the job was not
          finished.
      - text: At most one message, because the worker marks the job first and sends afterwards.
        why: >-
          Now a crash between the two steps loses the message. For a login code this is worse
          than a double.
      - text: At least one message. Give the provider the job's id, so that it can drop the second.
        right: true
        why: >-
          A second try is the only safe answer to a crash. The id lets a provider that supports
          it recognise the repeat, and the phone can drop a double too.
  - id: retry-storm
    ask: >-
      The SMS provider fails for 2 minutes. 40,000 jobs fail, and each tries again after
      exactly 10 seconds. The provider returns and falls over again. Why?
    options:
      - text: >-
          The jobs all return in the same moment. They need random waits, and a shared limit on
          how many are sent a second.
        right: true
        why: >-
          Jobs that failed together retry together. A random wait spreads them out, and the limit
          keeps all workers together below what the provider can take.
      - text: The provider has too few servers, so you need a second provider.
        why: A second provider helps in an outage. The same wave would hit it as well.
      - text: Ten seconds is too short. One minute solves it.
        why: The same 40,000 jobs then arrive together one minute later.
  - id: too-many
    ask: >-
      A post gets 300 likes in ten minutes, and its author gets 300 push messages. What do you
      change?
    options:
      - text: Send only the first one.
        why: The author never learns that the post did well, and that was the point of the message.
      - text: Let people switch off messages about likes.
        why: They need that setting too. Many will switch off everything before they find it.
      - text: Wait a little, then send one message that counts the likes.
        right: true
        why: >-
          Keep a count for each person and post, and send "Ana and 24 others" after some
          minutes. Codes and direct messages never wait like this.
---
