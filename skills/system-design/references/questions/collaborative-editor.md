---
title: Collaborative editor
level: advanced
summary: Let a whole newsroom write one article, some of them on a train, and end with the same text on every screen.
brief: >-
  A newspaper wants its reporters to write together. Two of them can be in one
  sentence, and the editor fixes the title above them. On a train the
  connection comes and goes, and the writing must not stop. Design the part
  that keeps all copies of an article the same.
scale:
  - figure: 1B
    label: articles, at all the newspapers that use it
  - figure: 2M
    label: articles open in the busiest hour
  - figure: "100"
    label: people in one article on an election night; two or three is normal
  - figure: 5/s
    label: changes from one person who types without a pause
  - figure: 1MB
    label: the text of a long article
functional:
  - Start an article, and open it as it is now.
  - Write in it with others, and see their words appear.
  - See who else is there, and where they are in the text.
  - Go on writing without a connection, and bring the changes back later.
nonFunctional:
  - Your own letters appear at once. People near you see them within 200 ms.
  - All screens end with the same text, and nobody's words disappear.
  - What the server has confirmed is still there after a crash.
  - It carries 2 million open articles, and 100 people in one of them.
  - An article opens in about a second, also when it is years old.
outOfScope:
  - Notes in the margin.
  - Photographs and tables.
  - Who may read or change an article.
  - Going back to an earlier text.
concepts:
  - real-time-collaboration
  - crdts
  - resource-apis
lesson: collaborative-editor
steps:
  - kind: functional
    minutes: 3
    prompt: >-
      Say what the editor must do, in three to five short sentences. Cover what
      two people can do in one article at the same time, what a person sees on
      opening it, and what happens without a connection.
    points:
      - id: write-with-others
        required: true
        text: What two people can do in the same article.
        ask: Two reporters have the same article open. What may each of them do, and what do they see?
        answer: Both write, even in one sentence, and each sees the words of the other appear.
      - id: open-current
        required: true
        text: What a person gets on opening it.
        ask: A third person opens the article an hour later. What is on their screen?
        answer: The text as it is now, with everything that others have written so far.
      - id: write-without-network
        required: true
        text: What happens without a connection.
        ask: The train enters a tunnel. Can the reporter still type, and where do those words end up?
        answer: The writing goes on. The changes join the others' when the connection is back.
      - id: who-is-here
        required: false
        text: People know about each other.
        answer: Each person sees the names and the cursors of the others.
  - kind: non-functional
    minutes: 3
    prompt: >-
      Say how well the editor must work, with a number where you can. Cover how
      soon you see your own letters and those of others, what is true when
      everybody stops typing, what "saved" promises, and how many connections
      and servers the busiest hour needs.
    points:
      - id: two-delays
        required: true
        text: One time for your own letters, and one for the others'.
        ask: I press a key. How soon do I see the letter, and how soon does the person next to me?
        answer: Yours appear at once, without the server. People in the same region see them within 200 ms.
      - id: same-text
        required: true
        text: What must be true when everybody stops typing.
        ask: Everybody stops typing. What can you promise about the text on their screens?
        answer: Every screen shows the same text. If two people wrote in one place, both texts are there.
        concept: real-time-collaboration
      - id: confirmed-is-kept
        required: true
        text: What "saved" promises.
        ask: The screen says "saved", and the server crashes. What may be missing afterwards?
        answer: The server says so only when the change is stored. A crash after that loses nothing.
        concept: real-time-collaboration
      - id: connections
        required: true
        text: Connections and servers, worked out.
        ask: How many people are connected in the busiest hour, and how many servers is that?
        answer: 2 million articles with two or three people are about 5 million connections. With 50,000 on each server, that is 100 servers.
  - kind: entities
    minutes: 2
    prompt: >-
      Say exactly what you store when somebody types one letter. Then say what
      an article of 1 MB is in your storage, so that five letters a second stay
      cheap.
    points:
      - id: change
        required: true
        text: The smallest thing that is stored.
        ask: Somebody types one letter. What exactly do you store?
        answer: "Change: article, version, who made it, and what was put in or taken out, and where."
        concept: real-time-collaboration
      - id: article
        required: true
        text: The article is not just one long text.
        ask: The article is 1 MB and somebody types five letters a second. Do you write 1 MB five times? What is an article in your storage?
        answer: "Article: title, and which saved text is the latest. Its text now is that saved text with the later changes."
      - id: saved-text
        required: false
        text: A saved text, with its version.
        answer: "Snapshot: the whole text at one version. Without it, opening would repeat every change since the first."
      - id: cursor-not-stored
        required: false
        text: What is never written to disk.
        answer: A cursor. It is old after a second, and the next one replaces it.
  - kind: api
    minutes: 5
    prompt: >-
      Give the calls to start and to open an article, and the messages that go
      over the open connection. Say what comes back besides the text, what a
      change says about the text it was made in, and what a person sends first
      after ten minutes away.
    points:
      - id: open-call
        required: true
        text: Starting and opening.
        ask: Which calls start an article and open one? What comes back besides the text?
        answer: POST /docs returns 201 with an id. GET /docs/{id} returns 200 with the text and its version, or 404.
        concept: resource-apis
      - id: open-line
        required: true
        text: A connection that stays open.
        ask: Omar typed something. How does it get to Mila's browser, which asked for nothing?
        answer: A WebSocket for each open article. The server must be able to speak first.
      - id: built-on
        required: true
        text: What a change says about the text it was made in.
        ask: A message says "put an s at place 9". Place 9 of which text?
        answer: "edit {base, at, insert}. The base is the last version this person had seen."
        concept: real-time-collaboration
      - id: come-back
        required: true
        text: What a returning person sends first.
        ask: A person was away for ten minutes. What does their screen send first, and what does it get?
        answer: join with fromVersion, the last version they have. The server sends everything after it.
        concept: real-time-collaboration
      - id: know-my-own
        required: false
        text: How a person finds out that a change was stored.
        answer: Each stored change names its session. An editor sends one change at a time, so finding its own name is the answer.
        concept: real-time-collaboration
  - kind: design
    title: Open the article
    minutes: 4
    scenario: >-
      An editor opens an article with 3 million changes behind it. Two reporters
      are typing in it at that moment.
    prompt: >-
      Say what you read so that the article opens fast. Then say what happens to
      the letters the two reporters type between that read and the live
      connection.
    points:
      - id: saved-plus-later
        required: true
        text: A saved text and the few changes after it.
        ask: What do you read, so that nobody waits for 3 million changes?
        answer: A worker saves the whole text every 10,000 changes. Opening reads the latest one and applies what came later, in about 10 ms.
      - id: no-hole
        required: true
        text: Nothing is lost between loading and going live.
        ask: The text is loaded, and the live connection is not there yet. Where do the letters typed in between go?
        answer: The screen joins from the version it loaded. The server sends the rest and adds this person in one step, so no change can fall between.
        concept: real-time-collaboration
      - id: count-versions
        required: false
        text: The screen can check it.
        answer: Versions count up by one. If a number is missing, the screen joins again.
        concept: real-time-collaboration
  - kind: design
    title: Two people in one word
    minutes: 6
    scenario: >-
      The text is "The flood", version 17. Mila adds an "s" at the end. Omar has
      not seen it yet, and adds a full stop in the same place.
    prompt: >-
      Follow both changes. Say what each person sees at once, who decides which
      change is first, and what happens to the place in the other one. Say when
      a change counts as saved, and when the others may see it. End with the
      text both read.
    points:
      - id: show-first
        required: true
        text: Nobody waits for their own letter.
        ask: What does each of them see before any server knows?
        answer: The screen shows it at once, and keeps the change until the server confirms it.
      - id: one-server
        required: true
        text: One place, or one fixed rule, puts the changes in order.
        ask: Who decides which change came first? What if Mila and Omar are connected to different servers?
        answer: The article's id decides the server, so Mila and Omar are on the same one. It takes their changes one after the other. A CRDT needs no such server, because every copy orders two letters in one place by the same rule.
        concept: real-time-collaboration
      - id: move-the-later
        required: true
        text: The later change still lands in the right place, on every screen.
        ask: Omar's change says "after nine characters". Is that still right? What do both screens read at the end?
        answer: Mila's "s" is version 18. Omar's full stop moves from 9 to 10 and is version 19. Omar's screen uses the same rule, and both read "The floods." With a CRDT nothing moves, because the full stop is tied to a letter and not to a number.
        concept: real-time-collaboration
      - id: store-then-say
        required: true
        text: Store, then confirm, then send on.
        ask: When can Mila's screen say "saved", and when may Omar see her letter?
        answer: The change goes into the log first. Then the server tells Mila that it is saved, and sends it to Omar.
        concept: real-time-collaboration
  - kind: design
    title: Who else is here
    minutes: 3
    scenario: >-
      Mila sees a blue line with Omar's name three lines below. Omar moves
      through the text with the arrow keys, then closes the laptop.
    prompt: >-
      Say how Omar's cursor reaches Mila, and what you store of it. Say what a
      lost update does. Then say what makes the blue line go when his laptop
      never says goodbye.
    points:
      - id: light-messages
        required: true
        text: Cursors use the connection, and not the log.
        ask: How is a cursor different from a change to the text? What happens if one update gets lost?
        answer: They are messages of their own. The server keeps the last one of each person in memory.
      - id: goes-away
        required: true
        text: A cursor ends by itself.
        ask: Omar never says goodbye. When does the blue line go?
        answer: After 30 seconds without a sign from Omar, the server tells the others that this session is gone.
      - id: line-moves
        required: false
        text: The line stays at its word.
        answer: When Mila writes above it, her screen moves Omar's cursor along, with the rule it uses for changes.
        concept: real-time-collaboration
  - kind: design
    title: On the train
    minutes: 5
    scenario: >-
      Lena's train enters a long tunnel. Her text is at version 120. She rewrites
      the ending. When the signal is back, the others are at version 400.
    prompt: >-
      Follow the new ending. Say where it is while there is no signal, what
      Lena's screen does first when the signal is back, how her changes fit into
      version 400, and what happens if the signal drops while she sends.
    points:
      - id: on-the-device
        required: true
        text: Her words are safe on the device.
        ask: The browser closes in the tunnel. Where is her new ending, and what did the screen tell her?
        answer: The changes wait in the storage of the browser. The screen says "saved on this device", which is true.
      - id: ask-what-missed
        required: true
        text: First she gets what she missed.
        ask: The signal is back. What does her screen do first?
        answer: She joins from 120 and receives 121 to 400.
        concept: real-time-collaboration
      - id: same-rule-longer
        required: true
        text: Her changes are moved past the others.
        ask: Her changes were made in version 120. How do they fit into version 400?
        answer: It is the rule for two people in one word, with a longer list. Her changes can be joined into one, and the 280 into another.
        concept: real-time-collaboration
      - id: only-once
        required: true
        text: Her ending is there once.
        ask: The signal drops again while she sends. Is the ending there once, twice or not at all?
        answer: After a break she joins before she sends. If one of the changes she receives is her own, it was stored, and she does not send it again. The session id is stored with the waiting changes, so a reopened browser still finds its own.
        concept: real-time-collaboration
  - kind: deep-dive
    title: The old server wakes up
    minutes: 5
    prompt: >-
      Suppose one server orders the changes of each article. It stops answering,
      and another one takes over. After twenty seconds the first one wakes up. It does not know that it was
      replaced, and it still has Omar's connection. What can go wrong
      now, and what stops it?
    points:
      - id: two-in-charge
        required: true
        text: Names the danger.
        ask: Omar types on the old server while Mila types on the new one. What does each of them see?
        answer: Two servers give out version 44, each to a different change. From then on the screens show different texts.
        concept: real-time-collaboration
      - id: log-refuses
        required: true
        text: Lets the log decide.
        ask: The old server does not know that it was replaced. What stops it, at the latest?
        answer: The log accepts one change for each article and version, and the new server wrote a takeover entry first. The old server's write is refused, so it stops and closes its connections.
        concept: real-time-collaboration
      - id: silent-readers
        required: false
        text: Thinks of people who only read.
        answer: If nobody on the old server types, nothing is refused, and its readers look at a text that no longer changes. It must also close articles that were moved away.
        concept: real-time-collaboration
  - kind: deep-dive
    title: Two desks in Tokyo
    minutes: 5
    prompt: >-
      Two reporters sit side by side in Tokyo and write one article. It was
      started in Virginia, and its server and its log are there. A message to
      Virginia and back takes 160 ms. Each sees the other's words late. Why, and
      what do you change?
    points:
      - id: follow-one-letter
        required: true
        text: Follows one letter, and adds up its way.
        ask: One of them types a letter. Which way does it go until the other one sees it, and how long does that take?
        answer: It goes to Virginia, waits for the log and for the 50 ms group, and comes back. That is about 200 ms at best. Measured, half took over 300 ms, because the change before it was still on its way.
      - id: move-the-log-too
        required: true
        text: Moves the log, and not only the server.
        ask: You start a server for this article in Tokyo. What does it wait for before it sends a letter on?
        answer: It stores each change first, and the log is still in Virginia, so nothing is gained. The article's server and its log move together.
        concept: real-time-collaboration
      - id: one-home
        required: true
        text: Changes the home while people write, and never has two.
        ask: They go on typing while you move the article. How do you make sure that no change is lost, and that Virginia takes none after the move?
        answer: Copy the changes, then close the log in Virginia with a last entry, so it refuses the old server. Copy the rest, open the article in Tokyo, and let the screens join there.
        concept: real-time-collaboration
      - id: lost-region
        required: false
        text: Says what "saved" means when a whole region is lost.
        answer: Copies within the region do not help then. Waiting for a copy in a second region makes each confirmation slower. Copying afterwards can lose the last second.
      - id: two-offices
        required: false
        text: Knows when moving does not help.
        answer: With one writer in Tokyo and one in Virginia, one is always far away. Accept that, or use a CRDT with a server in each region.
        concept: crdts
  - kind: deep-dive
    title: Election night
    minutes: 5
    prompt: >-
      One hundred people write in one article, each without a pause. The server
      takes the changes easily, and the telephones of the reporters get hot. Do
      the arithmetic, and fix it.
    points:
      - id: count-messages
        required: true
        text: Multiplies.
        ask: How many messages a second does the server send, and how many does one telephone get?
        answer: 500 changes a second, each to 99 people, are 49,500 messages a second. Each telephone gets about 500 of them.
      - id: collect-changes
        required: true
        text: Sends less often, and counts the price.
        ask: How many messages are left after your fix? What does it do to the 200 ms?
        answer: Collect for 50 ms and send one message to each person. That is 20 a second for a telephone and 2,000 in all, and it uses 50 of the 200 ms.
      - id: slow-reader
        required: false
        text: One slow telephone does not stop the others.
        answer: Each connection has a short queue. When it is full, the server closes it, and that person joins again from the last version they have.
  - kind: deep-dive
    title: The laptop in the drawer
    minutes: 5
    prompt: >-
      A reporter finds a laptop with an unsent chapter. It was offline for two
      months, and the article has 400,000 new changes. To save space, the log
      keeps 30 days. What do you do with the chapter?
    points:
      - id: cannot-move
        required: true
        text: Says why the normal way fails.
        ask: Why can the laptop not just join again and send its changes?
        answer: To move the chapter to its place, the server needs every change since then, and the first month is gone.
        concept: real-time-collaboration
      - id: keep-the-words
        required: true
        text: Does not guess, and does not throw away.
        ask: What does the reporter find when the laptop is online again? Where is the chapter?
        answer: Save the chapter as a copy beside the article and tell the reporter. A person puts it where it belongs.
      - id: why-thirty
        required: false
        text: Knows what the 30 days are for.
        answer: They save disk. Merging is not the problem, because 400,000 changes can be joined into one first. Keep them longer if people are often away for longer.
---

Each open article has one **article server**. It puts the changes in order,
stores them, and sends them to everyone there. This way of merging is called
operational transformation. A CRDT is as good in practice, but this question
follows the server that orders the changes. If you chose a CRDT, skip the points
about ordering. The trade-offs compare the two.

```mermaid
flowchart LR
  E[Writers] <-->|live| R[Router: article id]
  R <--> A[Article servers, ×100]
  A -->|store| L[(Log of changes, split by article)]
  E -->|open| D[Open service]
  D -->|newer| L
  D -->|latest| S[(Saved texts)]
  L -->|10,000 changes| W[Saving worker]
  W --> S
```

## Opening

The open service takes the latest saved text and applies the changes after it.
The screen then joins from that version. The server sends what is missing and
makes the person live in one step.

## Writing

A screen shows its own letter first, and sends the change with the version it
was made in. The server moves the change past everything newer, gives it the
next version and stores it. Then it confirms it, and sends it to the others.
Omar's full stop moves from place 9 to 10, and both screens read "The floods."

## Being away

Changes wait in the browser. On return, the screen joins from its last version,
receives what it missed and sends its own. If one of its own is in what it
received, that one was stored before the line broke. The log keeps 30 days. After a
longer time, the text becomes a separate copy that a person puts in place.

## When a server stops

The router gives its articles to other servers, and each one reads the log. Only
stored changes were confirmed, so no confirmed word is lost. The log takes one
change for each version, so the old server cannot write beside the new one.

## Far away

An article lives in one region, with its server and its log. When its writers
are in another region, both move there. The old log is closed with a last entry
first, so there is never a second home. People wait a second or two for each
other's words, and go on typing.

## Trade-offs

- One server for each article makes the order simple. Writers in two regions
  wait longer for each other's words, and a crash stops the article for some
  seconds.
- A CRDT such as Yjs needs no server to put things in order, and suits long work
  without a connection. Each character has an id, which costs space.
- Storing before confirming costs a millisecond or two for each change. When the
  disk pauses, every article on that server waits.
- No method repairs the meaning. Two people who rewrite one sentence apart keep
  all their words, and somebody has to read it again.
