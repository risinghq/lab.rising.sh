---
questions:
  - id: same-spot
    ask: >-
      Mila and Omar type at the same place in the same moment. Both screens must end with
      the same text, and no word may be lost. What decides the order?
    options:
      - text: The clocks of their laptops.
        why: Two laptops never agree on the time. The order would depend on whose clock is wrong.
      - text: One server that numbers the edits of a document.
        right: true
        why: >-
          Every screen applies the edits in the same order, and moves an edit past the ones
          it had not seen. Both words stay.
      - text: The last one to save wins.
        why: The other person's word is lost. That is the one thing the editor must not do.
  - id: ack
    ask: >-
      The server gets an edit. It must store it, tell the writer "saved", and send it to the
      others. Which comes first?
    options:
      - text: Tell the writer, because typing must feel fast.
        why: >-
          The writer's own screen already shows the letter. If the server crashes now,
          "saved" was a lie.
      - text: Send it to the others, because they are waiting.
        why: They could see a word that a crash then removes from the story.
      - text: Store it.
        right: true
        why: >-
          Then nobody hears about an edit that can disappear. In our build it added 1.2 to
          1.4 ms.
  - id: gap
    ask: >-
      Someone opens a story. The server reads all stored edits, and then adds them to the
      list of live readers. Once in a while, their copy is wrong for good. Why?
    options:
      - text: An edit arrived between the two steps.
        right: true
        why: >-
          It came too late for the read and too early for the live list. Send the last edits
          from memory and add the reader in one step, with nothing in between.
      - text: The network lost a message.
        why: The connection resends what is lost, in order. The edit here was never sent.
      - text: The snapshot was too old.
        why: An old snapshot only means more edits to apply after it. The result is the same.
  - id: hundred-people
    ask: >-
      A hundred people type in one story, 5 edits a second each. Every edit goes to the 99
      others at once. What is the first thing to change?
    options:
      - text: Split the people over two servers, so that each sends half the messages.
        why: Then two servers must agree on the order, and as many messages are sent as before.
      - text: Let each person type less often.
        why: It is their work. The system should send less, and not ask them to write less.
      - text: Collect edits for 50 ms and send each person one message.
        right: true
        why: >-
          49,500 messages a second become 2,000. It costs 50 ms of the 200 ms that people
          allow.
      - text: Move to a CRDT.
        why: It changes how edits merge. It does not change how many messages you send.
  - id: crdt
    ask: When is a CRDT the better choice for a shared editor?
    options:
      - text: Whenever more than one person types.
        why: One server that orders the edits handles this, and it is easier to reason about.
      - text: When much of the work is offline, or each region needs its own server.
        right: true
        why: >-
          Each character has a name that stays right on every copy, so copies can meet in any
          order. You pay with marks for deleted text and a stored format you do not own.
      - text: When edits must never be lost in a crash, because every copy holds the whole text.
        why: A crash loses what only one machine has, however well it merges. You still need a log.
---
