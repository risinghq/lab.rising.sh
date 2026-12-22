---
concepts: [live-delivery]
questions:
  - id: multiply
    ask: >-
      200,000 people watch, and 1,500 messages a second arrive. Every viewer gets every
      message. How many deliveries a second is that?
    options:
      - text: "1,500"
        why: That is what arrives. Each of these goes out to everybody.
      - text: "201,500"
        why: The two numbers multiply, because each message goes to each viewer.
      - text: 300 million
        right: true
        why: 1,500 × 200,000. The work is in sending, and storing 1,500 messages is easy.
  - id: between-servers
    ask: >-
      The viewers are spread over 5 servers. How does one message get to all of them with the
      least traffic between servers?
    options:
      - text: The server that got it sends it to each viewer.
        why: It holds only its own 40,000 viewers. The others are connected elsewhere.
      - text: It goes once to each of the 5 servers, and each gives it to its own viewers.
        right: true
        why: 5 messages cross the network between servers. The rest goes over lines that are open already.
      - text: Each server asks the database for new messages.
        why: It works with a short delay. One push to each server does the same without asking.
  - id: sample
    ask: A viewer's phone gets 1,500 messages a second and becomes hot. What do you send instead?
    options:
      - text: A sample of about 10 a second, in one bundle every half second.
        right: true
        why: >-
          A person reads a few lines a second. The sample looks the same, and the deliveries fall
          from 300 million a second to 400,000 bundles.
      - text: All of them, but compressed.
        why: It saves bytes. The phone still has to draw 1,500 lines a second.
      - text: All of them with a delay of 10 seconds.
        why: The same number arrives, only later.
  - id: own-message
    ask: With the sample in place, a viewer writes a message and does not see it. What do you do?
    options:
      - text: Raise the sample until most messages are shown.
        why: You are back at hundreds a second, and some writers still miss their own.
      - text: Explain in the chat that messages are sampled.
        why: True, and the writer still thinks that the app is broken.
      - text: The app shows its own message at once, whatever the sample contains.
        right: true
        why: >-
          The writer is the one person who looks for it. Messages of the streamer and the
          moderators are always sent too.
  - id: stopped
    ask: 200 viewers on weak connections stop reading. What happens on the server?
    options:
      - text: Their lines pile up in its memory, so it skips those viewers and then closes them.
        right: true
        why: In our run 200 of them added 1.5 GB in a minute. A limit for each viewer stops it.
      - text: Nothing. Only those viewers see an old chat.
        why: The server holds each line until the viewer takes it. That memory has no limit.
      - text: The server waits for them before it sends the next bundle.
        why: Then 200 people delay the chat of everyone else on that server.
  - id: removed
    ask: A moderator removes an insult. It must disappear from 200,000 screens. How?
    options:
      - text: Delete it in the database.
        why: The screens have their copy already. It stays there until they reload.
      - text: Send a removal with the message's id down the same path as the messages.
        right: true
        why: >-
          Every app hides the message with that id. Removals are always sent, or some screens
          keep the insult.
      - text: Let each app ask every few seconds which messages are still valid.
        why: 200,000 apps then ask all the time, for a thing that happens twice a minute.
---
