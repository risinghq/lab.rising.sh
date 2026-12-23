---
title: More on chat
summary: Where a billion messages a day are kept, and what to do when Redis holds millions of subscriptions.
---

# More on chat

The [lesson](../lessons/chat.md) delivers a message and loses none. These parts are about size.
Read them when the lesson is clear, or when an interviewer has time left.

## Deep dive: a billion a day

A message takes about 350 bytes with its index. A billion a day are more than 100 TB in a year.

- **What breaks:** one Postgres does not hold that, and it does not take 40,000 messages a second.
- **Fix:** split the messages by conversation. A conversation is on one machine, so its counter
  still works. See [sharding](../concepts/sharding.md).
- **Cost:** the conversations of one person are now on many machines. So keep a second table, split
  by person, that lists them. It is updated a moment later.

Move messages of more than a few months to cheaper storage. We did not build this part.

## Deep dive: millions of subscriptions

Say each of a server's 50,000 apps has a hundred conversations. The server subscribes to a channel
for each one, so it holds millions of subscriptions.

- **What breaks:** Redis needs memory for each of them, and a server that starts again must make
  them all again.
- **Fix:** keep a list in Redis of which server each person is on. Each server subscribes to one
  channel, its own. The sender looks up the members and publishes once to each server it needs.
- **Cost:** the sender does that work for each message, and a large group needs many servers.

| What Redis pays                 | A channel for each conversation | A list of who is where |
| ------------------------------- | ------------------------------- | ---------------------- |
| Work, message in a group of 500 | 56 µs                           | 800 µs                 |
| Memory for an open app          | 4.2 KB                          | 70 bytes               |

You can use both: the list for small conversations, and channels for the large ones.

> **Common mistake:** comparing the two by the messages only, and forgetting the subscriptions.
