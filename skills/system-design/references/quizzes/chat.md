---
topic:
  title: Chat messages
  summary: Deliver a message within a second, in the right order, and to a phone that was offline for a day.
  group: people
  order: 2
concepts: [live-delivery, sharding]
questions:
  - id: line
    ask: How does a message reach a person who has the app open?
    options:
      - text: The app asks for new messages every second.
        why: >-
          With 5 million open apps that is 5 million requests a second, and nearly all answers
          are empty.
      - text: The server opens a connection to the phone when a message arrives.
        why: A phone sits behind the network of its provider. Nobody can connect to it from outside.
      - text: The app keeps one connection open, and the server sends through it.
        right: true
        why: The phone opens the line once. After that, a message needs one small packet.
  - id: other-server
    ask: >-
      Ana is connected to server 3 and Ben to server 8. Ana sends him a message. What must
      happen first?
    options:
      - text: Server 3 stores the message, and then passes it on to server 8.
        right: true
        why: >-
          Ben's line can break at any moment. Once the message is stored, he gets it later even
          if this delivery fails.
      - text: Server 3 sends it to server 8, and server 8 stores it when Ben has seen it.
        why: If server 8 stops in between, nobody has the message, and Ana believes it was sent.
      - text: Move Ana and Ben to the same server.
        why: Ben also writes to 40 other people. They cannot all share one server.
  - id: order
    ask: >-
      Two people answer in the same group at almost the same time. Both phones must show the
      same order. What decides it?
    options:
      - text: The time on the phone that sent the message.
        why: Phone clocks differ by seconds or minutes. An answer can end up above its question.
      - text: The time at which each phone received the messages.
        why: Each phone receives them in its own order, so the two screens differ.
      - text: One number that counts up over all messages of the whole service.
        why: >-
          It works, and every message in the world then waits for one counter. Only the order
          inside a group matters.
      - text: A number that the server gives out for each conversation.
        right: true
        why: >-
          Each conversation has its own counter, so all phones agree and no conversation waits
          for another.
  - id: offline
    ask: >-
      Ben's phone was off for a day. The last message it has in a group is number 412. What
      does it do when it connects?
    options:
      - text: It asks for everything in that group after 412.
        right: true
        why: >-
          The number says exactly what is missing. The same question also fills a gap after a
          short break of the line.
      - text: It loads all conversations again.
        why: It is correct, and it loads years of messages to find a few new ones.
      - text: The server keeps a list of undelivered messages for each phone, and sends that.
        why: >-
          It works for one phone. With a tablet and a laptop too, the server keeps three lists
          for each person and must know when each may be cut.
  - id: double
    ask: >-
      Ana taps send in a tunnel. The app gets no answer and sends again. Ben sees the message
      twice. What was missing?
    options:
      - text: A longer timeout in the app.
        why: It makes the case rarer. The first message can still arrive while its answer is lost.
      - text: An id that the app gives the message before the first try.
        right: true
        why: The server finds the id on the second try, stores nothing and answers with the first message.
      - text: A check for the same text within one minute.
        why: People do write "ok" twice. The text does not say whether it is the same message.
---
