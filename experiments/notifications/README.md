---
title: Send notifications
summary: Codes that must arrive in seconds, next to a newsletter for millions, through providers that are slow, refuse and go away.
source: ../../skills/system-design/references/questions/notifications.md
started: 2026-12-14
status: building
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
