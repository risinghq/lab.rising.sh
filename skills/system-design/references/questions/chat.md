---
title: Chat
level: intermediate
summary: Carry a message to every phone in a conversation at once, and to the phones that were off when they come back.
brief: >-
  People write to each other, alone or in groups of up to 500. A message should
  appear on the other phones while both people are looking at the screen. A phone
  that was off shows everything it missed. Nobody reads a message twice, and
  nobody misses one. Design the sending and the receiving.
scale:
  - figure: 5M
    label: apps are open at the busiest time
  - figure: 1B
    label: messages a day
  - figure: 40K
    label: messages a second in the evening
  - figure: "500"
    label: people in the largest group
  - figure: 50K
    label: open connections that one of our servers can hold
functional:
  - Send a message to one person or to a group.
  - Show new messages at once while the app is open.
  - Show everything that was missed when the app opens again.
nonFunctional:
  - A message reaches an open app within half a second.
  - A message that shows as sent is never lost.
  - Everybody in a conversation sees the messages in the same order.
  - Losing one server loses no message.
outOfScope:
  - Calls and video.
  - Pictures and files.
  - Encryption between the phones.
  - Search in old messages.
concepts:
  - live-delivery
  - sharding
  - queues-and-retries
lesson: chat
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the chat must do, in three to five short sentences. Cover who can
      be in a conversation, what the other phone shows while the app is open,
      and what a phone shows after it was off.
    points:
      - id: send-to-people
        required: true
        text: Who can be in a conversation.
        ask: To whom can somebody write? How large can it get?
        answer: To one person, or to a group of up to 500 people.
      - id: see-at-once
        required: true
        text: What happens on the other phone while the app is open.
        ask: Two people look at the same conversation. One of them writes. What does the other one see, and when?
        answer: The message appears by itself. Nobody has to refresh.
      - id: catch-up
        required: true
        text: What a phone shows after it was off.
        ask: A phone was off all day. What must it show when it comes back?
        answer: Every message that it missed, in order.
      - id: sent-and-read
        required: false
        text: What the sender learns about a message.
        answer: That it was sent, how many have read it, and who when they ask.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Give each quality a number. Cover the time a message takes from one open
      app to another, and the servers it takes to hold all the open apps. Then
      say what may no longer happen to a message that shows as sent.
    points:
      - id: time-to-arrive
        required: true
        text: A time for a message.
        ask: How long may a message take from one open app to the other?
        answer: Under half a second at p99.
      - id: never-lost
        required: true
        text: What "sent" promises.
        ask: The sender sees that the message was sent. What may no longer happen to it, even if a server dies?
        answer: It is never lost. A message that shows as sent survives the loss of one server.
      - id: open-apps
        required: true
        text: The open apps in numbers.
        ask: How many apps are open at once, and how many servers does it take to hold them?
        answer: 5 million apps with one connection each. At 50,000 for a server that is 100 servers, and some more so that one can fail.
        concept: capacity-arithmetic
      - id: same-order
        required: false
        text: One order for everybody in a conversation.
        answer: All members see the messages of a conversation in the same order. Two conversations need no common order.
  - kind: entities
    minutes: 2
    prompt: >-
      Name each thing the chat must remember, and what it holds. Say what tells
      you which of two messages comes first, who gets a message, and what each
      person has already read.
    points:
      - id: message
        required: true
        text: A message and its place in the conversation.
        ask: What do you store about one message? What tells you which of two messages comes first?
        answer: "Message: conversation, number in that conversation, sender, text, time, and the id that the app made. The clocks of the phones do not agree, so the number gives the order."
        concept: live-delivery
      - id: member-position
        required: true
        text: Who is in a conversation, and how far each one is.
        ask: How do you know who gets a message? And how do you know what each of them has already read?
        answer: "Member: conversation, person, and the number of the last message they read. Unread messages are a subtraction."
  - kind: api
    minutes: 4
    prompt: >-
      Give the call that sends a message and the call that brings a phone up to
      date, with what goes in and what comes back. Say what happens when 5,000
      messages were missed.
    points:
      - id: send-call
        required: true
        text: Sending, and what comes back.
        ask: What does the app send for one message, and what does the answer tell it?
        answer: "A send over the open connection, with the conversation, the text and an id made by the app. The answer has the number that the message got. POST /conversations/{id}/messages does the same."
        concept: resource-apis
      - id: missed-call
        required: true
        text: Reading what was missed.
        ask: The app has been closed for a day. Which call brings it up to date? What if there are 5,000 new messages?
        answer: GET /conversations/{id}/messages?after=412 returns the next 100 messages, and the app asks again until none are left.
        concept: resource-apis
      - id: incoming
        required: false
        text: What the server sends without being asked.
        answer: "Over the open connection: a new message with its conversation and number, or the number up to which somebody has read."
  - kind: design
    title: Send a message
    minutes: 6
    scenario: >-
      Ines is connected to server 3 and writes to Omar, who is connected to
      server 8. Both have the conversation open.
    prompt: >-
      Follow the message from Ines to Omar. Say in which order server 3 does its
      work and when Ines sees "sent". Say how the message gets to server 8, and
      how it reaches an app that asked for nothing.
    points:
      - id: open-connection
        required: true
        text: How a message gets to a phone that did not ask.
        ask: Omar's app does nothing. How can the server reach it? What would it cost if every app asked once a second?
        answer: Each app keeps one connection open, a WebSocket for example, and the server writes to it. Asking every second would be 5 million requests a second, nearly all with no news.
        concept: live-delivery
      - id: store-then-pass
        required: true
        text: What server 3 does first.
        ask: Server 3 has the message. It can lose power at any moment. In which order does it do its work, and when does Ines see "sent"?
        answer: It stores the message, then answers Ines, then passes it on. If it dies after the first step, the message is still there.
        concept: live-delivery
      - id: find-the-server
        required: true
        text: How the message gets from server 3 to server 8.
        ask: Server 3 has no connection to Omar. How does the message reach him?
        answer: Every server subscribes to the conversations of its open apps, and server 3 publishes to that channel. A shared list that says who is on which server works too.
        concept: live-delivery
      - id: lost-on-the-way
        required: false
        text: A message that the channel loses is still shown.
        answer: The next message shows a gap in the numbers, but the last one has no next. So a server that lost its line to the channel compares the newest numbers with the store, and sends its apps what they miss.
        concept: live-delivery
      - id: number-by-server
        required: false
        text: The order is decided in one place.
        answer: The store gives each message the next number of its conversation, in the same step that saves it. A counter that runs apart from the saving leaves holes, and an app would wait for a message that does not exist.
  - kind: design
    title: Come back online
    minutes: 4
    scenario: >-
      Omar's phone was off for a day. The last message it has is number 412. The
      newest one is number 460.
    prompt: >-
      Follow Omar's phone from the moment it connects. Say how it gets the
      messages it does not have, and what happens to message 461, which arrives
      in the meantime.
    points:
      - id: ask-after-number
        required: true
        text: The phone says where it stopped.
        ask: How do you find out which messages Omar's phone does not have?
        answer: The app asks for everything after number 412. The server needs no list of what each phone has received.
        concept: live-delivery
      - id: no-gap
        required: true
        text: No message falls between the old ones and the live ones.
        ask: Message 461 arrives while the app is still reading the old ones. How does it make sure that nothing is missing?
        answer: The app opens the connection first and then asks for what it missed. The numbers show a gap, and it asks for that part again. A message that comes twice has the same number and is shown once.
        concept: live-delivery
      - id: closed-app
        required: false
        text: Reaches a phone whose app is closed.
        answer: Only the push service of the phone's maker can wake it. The push is a hint, and the app still asks for the messages itself.
        concept: live-delivery
  - kind: design
    title: Keep a billion messages a day
    minutes: 4
    scenario: >-
      A message takes about 350 bytes with its index. After a year there are some 128 TB of
      them. People almost always read the newest messages of one conversation.
    prompt: >-
      Say how you split the messages over many machines, and what one opened
      conversation reads. Then say where the app's first screen gets the list of
      all conversations of one person.
    points:
      - id: split-by-conversation
        required: true
        text: What decides where a message is stored.
        ask: One database cannot hold this. What do you split by, so that opening a conversation asks only one machine?
        answer: By conversation. All its messages are on one machine, sorted by number, and the newest 50 are one read.
        concept: sharding
      - id: list-of-conversations
        required: true
        text: The first screen does not ask every machine.
        ask: The first screen shows all of Omar's conversations. They are now on many machines. Where does that list come from?
        answer: A second table, split by person, has the conversations of each one with the last message. Each new message updates it after a moment.
        concept: sharding
      - id: old-messages
        required: false
        text: Old messages cost less.
        answer: Messages older than a few months go to cheaper storage, because hardly anybody opens them.
  - kind: deep-dive
    title: The same message twice
    minutes: 4
    prompt: >-
      Ines writes on a train. The app sends the message, the tunnel begins, and
      no answer comes. The app sends it again at the next station. Omar reads it
      twice. Why, and how do you stop it?
    points:
      - id: answer-was-lost
        required: true
        text: Says what the server knew.
        ask: Did the first try fail? What did the server do with it, and what does the app know about that?
        answer: The message was stored the first time, and only the answer was lost. The app cannot tell the difference, so it is right to try again.
      - id: id-from-the-app
        required: true
        text: The second try is recognised.
        ask: Two people can both write "ok", and so can one person twice. How does the server know that this is the same message?
        answer: The app makes an id before the first try and sends the same one again. The id is unique in the store, so the second try returns the number of the first. The server also passes it on again, because it may have died before it did so the first time.
        concept: idempotent-payments
      - id: waiting-on-the-phone
        required: false
        text: The message survives on the phone.
        answer: The app keeps unsent messages on the phone with their ids, and sends them in order after a restart.
  - kind: deep-dive
    title: Fifty thousand come back at once
    minutes: 5
    prompt: >-
      One connection server is restarted for an update. Its 50,000 apps connect
      again in the same second, and each asks for its missed messages. The store
      slows down, the apps give up and try again. How do you keep this small?
    points:
      - id: spread-the-return
        required: true
        text: The apps do not all come in the same second.
        ask: What decides when each app tries again? What happens with the ones that fail?
        answer: Each app waits for a random time and doubles the wait after each failure. The first wait is short, a second or two, because each person sits in silence for that long.
        concept: dependency-failure
      - id: leave-slowly
        required: true
        text: A planned restart sends them away in parts.
        ask: You know about this restart before it happens. What can the server do with its connections first?
        answer: It takes no new connections and closes the old ones a few hundred at a time, over some minutes. The other servers take them.
        concept: safe-rollouts
      - id: cheap-question
        required: false
        text: Most of them have missed nothing.
        answer: The app sends its last numbers in one question, and the server compares them with the newest number of each conversation. Messages are read only where there is something new.
  - kind: deep-dive
    title: Read by everybody
    minutes: 5
    prompt: >-
      A group has 500 members, and every phone tells the others "I have read
      this". Somebody writes one message, and the servers are busy for seconds.
      What does this one message cost, and how do you make it cheap?
    points:
      - id: count-the-receipts
        required: true
        text: Says how many messages one message makes.
        ask: 500 people read it, and each of them tells all the others. How many deliveries is that?
        answer: About 250,000. The message itself was delivered 499 times.
        concept: capacity-arithmetic
      - id: send-fewer
        required: true
        text: Puts many receipts into one.
        ask: Who needs to know that somebody has read it, and how soon? What can you send instead?
        answer: Collect them for a few seconds and send one count, or tell only the sender. Save the collected ones in one write too. The names are read when somebody opens the list.
        concept: live-delivery
      - id: one-number-each
        required: false
        text: Stores a position, not a mark for each message.
        answer: Each member has one number, the last message they read. It covers every message before it.
---

Each app keeps one **WebSocket** to a connection server. **Postgres**, split by
conversation, has the messages. **Redis** carries each new message to the servers
whose apps have that conversation.

```mermaid
flowchart LR
  I[Ines] <-->|WebSocket| A[Connection server 3]
  O[Omar] <-->|WebSocket| B[Connection server 8]
  A -->|1. store, get number| PG[(Postgres: split by conversation)]
  A -->|2. publish| R[(Redis: a channel for each conversation)]
  R -->|subscribed| B
  B -.->|after 412| PG
  PG -->|changes| W[Worker]
  W -->|last message| L[(Conversations of each person)]
  W -->|app is closed| P[Push service]
```

## A message

Server 3 stores the message. The store gives it the next number of the
conversation, and a second copy of the database has it too. Ines sees "sent" now. Then server 3 publishes the message, and
server 8 writes it to Omar's connection.

The app made an id before the first try. A second try with the same id gets the
number of the first one, and the message is published once more. Server 3 may
have died after it stored the message and before it published it. A phone that
gets the same number twice shows it once.

## Coming back

The app connects, subscribes, and asks for everything after the last number it
has. A live message may arrive in the meantime. The app puts messages in order by
number and shows each one once.

The publishing may lose a message. The next message then shows a gap in the
numbers. If the lost one was the last of its conversation, nothing follows it.
So a server whose connection to Redis broke reads the newest numbers of its
open conversations when the connection is back, and tells its apps. An app that is
behind asks for what is missing.

## The first screen

The list of a person's conversations is a table of its own, split by person. A
worker updates it from the stored messages, so it may be a second late. An app
that has just connected must not trust it alone: a message of the last second is
not in it yet. The app also asks for the newest numbers of its conversations.

## When something fails

If a connection server dies, its apps wait a random time and connect to another
one. No message was only in its memory. If Redis is down, messages are stored
but do not appear at once. "Sent" does not wait for Redis. Each server notices
that its connection is gone, and asks the store every few seconds for the newest
numbers of its open conversations until Redis is back. If
one part of the store is down, its conversations cannot send, and all others
can.

## Trade-offs

- One number for each conversation means one writer for it. A group of 500 people
  never writes faster than that.
- A channel for each conversation is simple. An app with 300 conversations needs
  300 subscriptions on its server, and 50,000 such apps need millions. A list of
  who is on which server needs one channel for each server. It then costs a
  lookup for every member, which is much work in a group of 500.
- Read receipts arrive as a count after a few seconds. In a small group they
  could come at once.
