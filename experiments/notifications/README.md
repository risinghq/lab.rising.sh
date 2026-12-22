---
title: Send notifications
summary: Codes that must arrive in seconds, next to a newsletter for millions, through providers that are slow, refuse and go away.
source: https://lab.rising.sh/practice/notifications/
started: 2026-12-14
question: notifications
status: done
lesson: After an outage, longer waits are not enough. A limit that all workers share keeps the company that came back from falling again.
---

## Brief

Our own interview question asks for the part of a shop that tells its customers
things: a code to sign in, a parcel on its way, a like on a photo, a newsletter.
The mails, texts and pushes leave through companies outside.

The scale is 20 million messages a day. The Monday newsletter goes to 3 million
customers, and the mail company takes 1,000 mails a second. A customer waits for
a code for about ten seconds.

The question says which queue, limit or rule answers each problem. Nobody had
tried them. This experiment builds the design, sends the newsletter while people
wait for codes, and takes the companies away.

## Design

- The service that has something to say writes a message and gets an answer. A
  worker sends it later.
- The queue is the table of messages. A worker takes some, with a time by which
  it must be done. If the worker dies, the time passes and another one takes
  them.
- Codes and orders have their own queue, and each channel has its own places for
  open calls. A mail company that takes twenty seconds fills only the places for
  mail.
- One bucket in Redis holds the whole company's limit. The newsletter may take
  from it only while some is left for the codes.
- A company that fails many times in a row is left alone for a moment. Then one
  call tries it. A message comes back after a random wait that grows.
- The newsletter is written in parts of a thousand. The part and the place where
  the next one starts are saved in one transaction.
- Likes on one photo wait two seconds and leave as one message. Taking the
  message closes it, so a later like starts a new one.

The [lesson](../../skills/system-design/references/lessons/notifications.md) goes
through the design step by step, with diagrams.

## Build

`src/` is the service:

- `schema.sql`: the choices of each customer, the addresses, the messages and
  the newsletters.
- `messages.ts`: every change of a message.
- `worker.ts`: takes messages, checks them once more, and calls the company.
- `campaign.ts`: writes the newsletter's messages, part by part.
- `allowance.ts`: the limit that all workers share.
- `breaker.ts`: stops the calls to a company that is away.
- `provider.ts`: what we need from a company that sends.

The companies are servers in `bench/`. They take as long as we say, refuse what
is too fast, lose answers and go away.

`bun run measure` starts a Postgres and a Redis of its own, runs every test in
`bench/`, and writes `results.json` and the charts. It needs Linux, Postgres 18
and Redis 8.

```sh
cd experiments/notifications
bun run measure
```

## Measurements

The runs used a 24-core server (AMD EPYC 7B13), twice. Postgres and the workers
are real. The companies that send mail and text messages are programs that we
can make slow, full or dead. The tables show the first run. The second one gave
nearly the same numbers, except where we killed programs: how many messages a
crash hits is chance.

| Claim in our first text | Measured |
| --- | --- |
| Each channel has its own queue and its own workers. | **Yes.** With shared places, a slow mail company stopped 9 of 10 text messages. |
| Keep 200 mails a second free for codes. | **It works, and something simpler is better.** Let the newsletter leave a little room in one shared limit. |
| A wait that doubles, with a random part, is enough after an outage. | **It helps, and it is not enough.** The company fell twice more, and the last message left after 100 seconds. With a limit that all workers share it never fell, and all were sent after 27. |
| A breaker stops the calls while the company is down. | **Yes.** It saves calls. It does not stop the second fall. |
| After five tries, a message goes to a list for a person. | **Wrong.** The company was away for 30 seconds and 2,000 good messages were given up. |
| The newsletter notes how far it got. | **Only in the same transaction.** Otherwise a crash skips customers or writes to them twice. |
| The first like makes a message and the next ones raise its count. | **Half.** 1,708 of 20,000 likes vanished until taking the message closed it. |

### A slow mail company must not stop a text message

Each mail took 20 seconds. Workers have 100 places for open calls.

| Places | Text messages that arrived | The slowest of them |
| --- | --- | --- |
| One set for all channels | 196 of 2,000 | 18.7 s |
| A set for each channel | 1,996 of 2,000 | 0.13 s |

### Codes and a newsletter through one mail company

The company takes 1,000 mails a second. 100 codes a second arrive, and then
1,000 codes at once.

| How they share | Slowest 1% of codes | After 1,000 at once | Newsletters a second |
| --- | --- | --- | --- |
| One queue | none arrived | none arrived | 930 |
| Two queues, one limit | 305 ms | 3.0 s | 825 |
| A fixed part for each | 120 ms | 6.3 s | 760 |
| The newsletter leaves some | 123 ms | 1.25 s | 824 |

A fixed part is safe and slow. Nobody may use what the other one leaves.

### A company that comes back falls again

The company was away for 30 seconds, and 40,000 messages waited. It takes 2,000 a
second and falls above that.

| What the workers do | Falls | Everything sent after |
| --- | --- | --- |
| Try again after a fixed wait | 24 | not in two minutes |
| A wait that doubles | 3 | not in two minutes |
| A wait that doubles, with a random part | 2 | 100 s |
| The same, with a breaker | 19 | 110 s |
| One limit that all workers share | 0 | 27 s |
| The limit and the breaker | 0 | 27 s |

![How often the company fell again: 24 times with a fixed wait, twice with growing and random waits, never with a shared limit](charts/falls-again.svg)

A breaker alone makes more falls. When its one test call works, every worker sends
at full speed again. Beside the limit it is still worth it. With it, the workers
made 516 useless calls during the outage. Without it they made 45,059.

### When a worker dies, choose what may happen

We killed 94 workers while 15,000 messages went out.

| "Sent" is written | Lost | Sent twice |
| --- | --- | --- |
| Before the call | 40 | 0 |
| After the call | 0 | 780 |
| After the call, and the company knows the message's id | 0 | 0 |

### A campaign must note its place with the messages

The list had 1 million customers. We killed the program that writes it about 180
times.

| The program notes how far it is | Customers without a mail | With two |
| --- | --- | --- |
| Before it writes the messages | 55,000 | 0 |
| After it writes them | 0 | 138,000 |
| In the same transaction | 0 | 0 |

### What these numbers do not show

- The companies are our own programs. A real one may slow down first, and not
  fall at once.
- The messages went to nobody. How many mails end as spam is not measured.
- All workers ran on one machine, so the shared limit was one call away. With
  several regions it is further.
- The rented server has a slow disk, about 25 MB a second.

## Comparison

There was no outside grading of this design. We compare the build with what our
own question, drill and concept page said before it.

The separate queues were right. The part about a company that comes back was not
enough: wait longer each time, and add a random part. The random part did help.
Without it the messages were not through after two minutes. But 40,000 messages
waited, and spread out they were still more than the company could take.

## Lesson

Waiting longer does not make the waiting work smaller. When something comes back
after an outage, protect it with a limit that everybody shares.
