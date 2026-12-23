---
title: Notifications
summary: Send mails, texts and pushes through companies that are slow, limited and sometimes away.
---

# Worked example: a notification service

## The problem

A shop has many teams, and each of them has something to tell its customers: a sign-in
code, an order, a newsletter. One service sends it all. The sending is done by outside
companies, one for mail, one for text messages and one for pushes.

- Scale: 20 million messages a day. On Monday morning the newsletter goes to 3 million
  customers.
- Out of scope: writing and translating the texts, our own mail servers, and measuring
  who opened a mail.

Four questions change the design. Ask them, then state the answer you assume:

- **What is in a hurry?** A sign-in code leaves within 5 seconds. A newsletter may take two
  hours.
- **What do the companies allow?** The mail company takes 1,000 mails a second from us.
- **Which is worse, a lost message or a second copy?** A lost one.
- **What may a customer turn off?** The newsletter and the likes. A code is always sent.

## Functional requirements

- A team sends one message to one customer, or to millions.
- A customer chooses which kinds they get, and on which channel.

## Non-functional requirements

- The team gets its answer in under 100 ms, whatever the companies do.
- A code leaves within 5 seconds, also on newsletter day.
- No accepted message is lost. A second copy is rare.
- One company that is away stops no other channel.

Arithmetic: 20 million a day are 230 a second. The newsletter is 3 million mails at
1,000 a second, so 50 minutes. Nothing that we build makes that shorter. What we decide is
who goes first.

## Core entities

```mermaid
erDiagram
  CUSTOMER ||--o{ CHOICE : "turns off"
  CUSTOMER ||--o{ MESSAGE : "gets"
  CAMPAIGN ||--o{ MESSAGE : "is written out as"
  MESSAGE {
    bigint id PK
    string key "unique"
    string kind
    string channel
    string state "waiting, sent, failed"
    timestamp next_try
  }
  CHOICE {
    bigint customer_id PK
    string kind PK
    string channel PK
    boolean wanted
  }
  CAMPAIGN {
    bigint id PK
    string template
    bigint done_to "the last customer written"
  }
```

- **Message:** its key is unique, so asking twice makes one message. It holds the name of a
  template and the values to fill in, such as the order number. The full text is made only when
  it is sent, so three million newsletters do not store three million copies of it.
- **Campaign:** one message to many. It remembers how far its list is written, so a restart
  goes on from there.

## API

- `POST /messages` with `{key, customer, kind, values}` returns `202 {id}`: accepted, not yet
  sent. The same key returns the same message.
- `POST /campaigns` with `{key, template, group}` returns `202 {id}`. No team makes 3 million
  calls.
- `PUT /customers/{id}/choices` turns a kind on or off for a channel.

## Design: accept now, send later

```mermaid
flowchart LR
  T[A team's service] -->|1. message| N[Notification service]
  N -->|"2. waiting"| PG[(Postgres)]
  W[Worker] <-->|"3. take, 5. mark sent"| PG
  W -->|4. send| M[Mail company]
  classDef new fill:#dbeafe,stroke:#2563eb
  class N,PG,W new
```

1. The service writes the message and answers. At 5,000 messages a second the middle
   answer took 2.3 ms.
2. A worker takes the message for a minute. It is only lent. If the worker dies, the minute
   ends and another one takes it.
3. The worker marks it as sent after the company says yes.

**Why is a table the queue?** The load is small, and the message, its state and the queue are
then one row. See [queues and retries](../concepts/queues-and-retries.md).

The team never waits for a company. A mail company that needs 20 seconds does not change the
answer to the team.

## Design: the team's side keeps the message too

**What is missing:** the shop saves an order and then calls our service. If the shop's server
dies between the two, the order exists and the mail is never asked for. We cannot repair that,
because we never heard of it.

```mermaid
flowchart LR
  T[Team's service] -->|"order and message"| D[(Team's database)]
  D -->|unsent| W[Team's worker]
  W -->|until accepted| N[Notification service]
  classDef new fill:#dbeafe,stroke:#2563eb
  class D,W new
```

So the team writes the order and the message to send in one transaction. Both are saved, or
neither is. A worker of the team sends the message to us until we accept it. It may send one
twice, and the key makes the second one the same message. This table is called an
[outbox](../concepts/queues-and-retries.md).

## Design: a limit on open calls for each channel

Each worker can have only so many calls open. Say 100. The mail company becomes slow, and
each mail takes 20 seconds.

- **One limit for all:** after a moment, mails fill all 100 calls. In our test
  196 of 2,000 text messages arrived in time.
- **A limit for each channel:** 1,996 of 2,000 arrived, half of them within 80 ms.

Give mail, text and push a limit of their own. This is called a
[bulkhead](../concepts/dependency-failure.md): a full mail side cannot take what the others
need.

## Design: a code on newsletter day

It is Monday at 9. Three million mails wait. Amira asks for a sign-in code.

- **What breaks:** in one queue, the code stands behind the newsletter for 50 minutes.
- **First try:** two queues, one for codes and one for the newsletter. Both still share the
  company's limit of 1,000 mails a second, and the newsletter uses it up every moment. When
  1,000 people asked for a code at once, the last ones waited 3 seconds.

Three seconds is inside our target, but it leaves little room. A bigger rush, or a slow moment at the
mail company, would push the codes past it.

## Design: keep some of the limit for the codes

**Fix:** the newsletter must always leave some of the limit unused.

Picture the limit as a bucket that gets 1,000 permits a second. Each mail takes one permit, and a
mail that finds none waits. A code may take any permit. The newsletter may take one only while
the bucket holds more than a small reserve.

```mermaid
flowchart LR
  C[Queue: codes] -->|any permit| B
  N[Queue: newsletter] -->|only above the reserve| B["Bucket: 1,000 permits a second"]
  B --> M[Mail company]
  classDef new fill:#dbeafe,stroke:#2563eb
  class C,N,B new
```

| How they share             | Last code of 1,000 at once | Newsletters a second |
| -------------------------- | -------------------------- | -------------------- |
| One queue                  | did not arrive             | 930                  |
| Two queues, one limit      | 3.0 s                      | 825                  |
| The newsletter leaves some | 1.25 s                     | 824                  |

All workers must see the same bucket, so it lives in Redis. Orders and likes can have a third queue,
between the two.

**Cost:** the newsletter runs a little slower. At 824 a second it takes about an hour, well inside
its two hours.

The [token bucket](../concepts/token-bucket.md) page builds this limit step by step.

> **A good place to stop the first time.** The service now accepts a message, sends it and lets
> the urgent ones go first. Try the first questions of the [drill](../quizzes/notifications.md). The
> deep dives below ask what happens when something dies.

> **A good place to stop the first time.** The service now accepts a message, sends it and lets
> the urgent ones go first. The deep dives below ask what happens when something dies.

## Deep dive: a worker dies in the middle

A worker sends the mail for order 5120. The company accepts it. The worker dies before it
writes "sent".

- **What breaks:** the row looks as if nothing happened. The next worker sends again.
- **Fix:** send first, and write "sent" after the company says yes. Give each call the id of the
  message. A company that remembers the id answers yes and sends nothing.
- **Cost:** with a company that does not remember, a second copy stays possible.

We killed 94 workers while 15,000 messages went out:

| When the worker writes "sent"                | Lost | Sent twice |
| -------------------------------------------- | ---- | ---------- |
| Before the call                              | 40   | 0          |
| After the call                               | 0    | 780        |
| After the call, and the company knows the id | 0    | 0          |

## Deep dive: the company is back, and falls again

The text message company was away for 30 seconds. 40,000 messages wait. It comes back, and it
can take 2,000 a second. Above that it falls again.

- **What breaks:** all the waiting messages go out at once, and the company falls. Longer and
  random waits spread them out, but they do not make them fewer.
- **Fix:** a limit that all workers share, below what the company takes.
- **Cost:** one more thing that all workers must reach, and a number you must know.

We tried three ways to send the messages that waited:

| What the workers do                    | Falls | All sent after     |
| -------------------------------------- | ----- | ------------------ |
| Try again after a fixed wait           | 24    | not in two minutes |
| A wait that doubles, and a random part | 2     | 100 s              |
| One shared limit for all workers       | 0     | 27 s               |

> **Common mistake:** answering "retry with a growing, random wait" and stopping there. It
> helps, and the company still fell twice. Only the shared limit kept it up.

## Deep dive: stop calling a company that is away

While the text message company was away for 30 seconds, our workers kept calling it.

- **What breaks:** every call fails, and each message may try only five times. In a second test,
  2,000 messages used up their tries during the outage, and all of them were dropped.
- **Fix:** a circuit breaker. After several failures in a row it stops all calls to that
  company. Now and then it lets one through, and when that one works, it opens the way again. No
  message was dropped then. In the outage with 40,000 messages, failed calls went from 45,059 to 516.
- **Cost:** it does not replace the shared limit. When the way opens, everything still goes out
  together.

## Deep dive: when to give up

Some messages can never arrive, and some arrive too late to help.

- **Give up by age:** a code after its few minutes, a newsletter after a day.
- **A wrong address** fails at once. Trying again cannot help.

Put the messages that failed on a list, so a person can look at them. See
[dependency failure](../concepts/dependency-failure.md).

## Deep dive: the list for three million

The campaign is written out as 3 million messages, a thousand at a time. In our test
the list had 1 million customers, and we killed the program that writes it about 180 times.

| Where the campaign notes how far it is | Customers without a mail | With two mails |
| -------------------------------------- | ------------------------ | -------------- |
| Before it writes the messages          | 55,000                   | 0              |
| After it writes the messages           | 0                        | 138,000        |
| In the same transaction                | 0                        | 0              |

Read the customer's choice when the mail is sent, and not when the list is made. In our test
1,126 customers turned the newsletter off while their copy waited, and did not get it. For
17 the mail was already on its way.

## Deep dive: three hundred likes

A photo is popular, and 300 people like it in ten minutes. Nobody wants 300 pushes.

- **Fix:** the first like writes a message that is due in a few minutes. The next ones find it
  and raise its count.
- **What breaks:** a worker takes the message and reads 12 likes. Like 13 arrives and raises the
  count of a message that has already left. In our test 1,708 of 20,000 likes vanished like
  this.
- **Fix:** taking the message closes it. Like 13 then starts a new one. No like was lost.

## Other designs that work

- **A queue product, such as SQS or RabbitMQ.** It takes the lending and the trying again off
  your hands. The choice, the state and "collect the likes" still need a database.
- **Kafka.** Good when other teams read the same events. It keeps messages in lines, and one slow
  message holds up everything behind it. So each channel needs its own line, and so do urgent
  messages.
- **A second company for each channel.** Then a company that is away costs a switch and not a
  wait. You pay for two, and the switch must be tried often.

## Say it in a minute

"Teams post a message and get a 202 after one write. Workers take messages from the table, for
a minute at a time, and mark them sent after the company says yes, with the message id on every
call. So nothing is lost, and a copy is rare. Codes and newsletters have their own queues, and
each channel has its own limit on open calls. All mails share one limit, and the newsletter
always leaves some of it for the codes. When a company comes back, a shared limit keeps us
from pushing it over, and a breaker stops useless calls before that. A campaign is written in
parts, with its position in the same transaction. The choice is read just before sending."

Now close the page and say it yourself.

## Built and measured

We built the design with sending companies of our own that are slow, limited and away, and
measured each step. The code and the results are in the
[notifications experiment](../../../../experiments/notifications/).
