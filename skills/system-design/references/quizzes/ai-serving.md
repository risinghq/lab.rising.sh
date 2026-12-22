---
topic:
  title: Serving an AI model
  summary: Every answer takes seconds on a machine that costs a fortune. Keep the first word quick and the bill small.
  group: scale
  order: 7
concepts: [capacity-arithmetic, waiting-room, dependency-failure]
questions:
  - id: how-many
    ask: >-
      15 people a second ask a question. An answer has 400 tokens on average. A token is a piece
      of a word, about four letters in English. Say that one GPU writes 2,000 tokens a second when it works on many answers at once. How many GPUs do you need at
      least?
    options:
      - text: "1"
        why: One writes 5 answers a second. 15 a second arrive.
      - text: "3, and some more for the busy minutes"
        right: true
        why: >-
          15 × 400 is 6,000 tokens a second, and 6,000 ÷ 2,000 is 3. Count tokens, because the
          number of requests says little about the work. The real speed depends on the model and
          the GPU, so measure it.
      - text: "15, one for each question"
        why: A GPU that works on one answer is mostly idle. It can write many side by side.
  - id: batch
    ask: >-
      A GPU works on 16 answers together. One has 2,000 tokens, and the others have 50. The other
      15 places are empty after a moment. What do you do?
    options:
      - text: Let a new question take a place as soon as an answer is finished.
        right: true
        why: >-
          The model writes one token for each answer in every round, so the group can change
          between two rounds. This is called continuous batching.
      - text: Wait until the long answer is done, then take the next 16.
        why: The GPU works for one person most of the time, and the queue grows.
      - text: Limit all answers to 50 tokens.
        why: The person with the long answer needed it.
  - id: first-word
    ask: >-
      An answer takes 12 seconds to write. People leave after 3 seconds of an empty screen. What
      is the cheapest fix?
    options:
      - text: A smaller model that needs 3 seconds.
        why: It may be right for easy questions. For the others, the answers get worse.
      - text: More GPUs.
        why: They let more people in at once. One answer is still written word by word.
      - text: Send each word when it is written.
        right: true
        why: >-
          People read more slowly than the model writes. What counts is the time to the first
          word, so measure that.
  - id: too-many
    ask: >-
      A newspaper writes about you. 60 people a second ask, and your GPUs manage 20. A new GPU is
      ready after 5 minutes. What happens in those 5 minutes?
    options:
      - text: Everybody waits in a queue until it is their turn.
        why: >-
          40 more people join it each second. After 5 minutes there are 12,000 in the queue, and
          the last one waits for 10 minutes.
      - text: >-
          The queue has a limit. Anybody past it gets an honest "try again", or a smaller model.
        right: true
        why: >-
          Those who are let in get a quick answer. A queue without a limit makes everybody leave,
          and the GPUs then write for people who are gone.
      - text: All 60 get a place on the GPUs at once.
        why: The memory of a GPU holds a limited number of answers. Beyond that it fails or crawls.
  - id: same-start
    ask: >-
      Each question begins with the same 3,000 tokens of instructions, and the person writes 100.
      What can you save?
    options:
      - text: Nothing. The model must read everything each time.
        why: It must know the start. It can keep what it worked out from it.
      - text: Cache the finished answers by question.
        why: Two people seldom write the same 100 tokens, so the cache hardly ever has the answer.
      - text: Keep the model's state after the first 3,000 tokens, and begin there.
        right: true
        why: >-
          The GPU then reads 100 tokens and not 3,100. Put what changes, such as the date, at the
          end, because the saved part ends at the first difference.
---
