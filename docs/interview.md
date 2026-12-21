# The interview

Each step of a practice run has three stages:

1. **Answer.** The reader writes with the prompt and the brief in view.
2. **Interview.** An AI interviewer reads the answer and asks about one open
   required point at a time: first a question, then a hint. After that the
   point is missed. A question must not contain its own answer. Each reply also
   marks the points. The page shows how many are covered and how many are left,
   with the reader's own words under each mark. A point that the words only
   touch says what they leave open, never what fills the gap. A point that the
   reader has not touched is counted, not named.
3. **Check.** The points and their model answers appear below the answer. The
   points the interviewer heard are ticked, each with the reader's own words as
   evidence. The reader can change any tick.

The interviewer is Claude, called by [`site/worker`](../site/worker), which keeps
no copy of the answer.

The reader can speak an answer or a reply. A speech model on Workers AI writes
the recording down, and the words go into the text box, where the reader
corrects them before sending. The Worker keeps no copy of the recording.

Both models share one daily budget, set in
[`meter.ts`](../site/worker/meter.ts).

## Without the interviewer

When a call fails, the budget is spent or there is no key, the second stage lists
the `ask` of every required point instead. The reader improves the answer and
ticks the points alone.

The reader can also copy a prompt that makes their own AI assistant the
interviewer. It carries
[the interviewer's rules](../skills/system-design/references/interview/rules.md)
and the step's points.

## The diagram

`design` and `deep-dive` steps take a diagram as well as text. The reader adds
components, connects them by dragging, names the arrows and moves the
components. The run keeps the diagram as text, and the reader can edit that text
instead:

```text
Client -> Service: POST /links
Service -> Cache -> Database
[Queue]
```

A line in square brackets is a component with no arrow yet. A run draws one
diagram from the text of every such step so far. The interviewer reads this
text, so where a component stands on the screen never changes the result.

"Draw my answer" reads the arrows out of the reader's sentences, and the reader
picks which ones to add. Every name, label and quote of an arrow must be in the
reader's words, so the drawing shows the design they described and never the
model answer.

## Scoring the model

Run the matching eval after a change to a prompt or to the model. Each one needs
`ANTHROPIC_API_KEY`, from the environment or from `.env`, and calls the paid API.

| Command | Scores against |
| --- | --- |
| `bun run eval:interview` | [`eval/interview/`](../site/eval/interview): answers with the points they meet and miss. |
| `bun run eval:draw` | [`draw/cases.ts`](../site/eval/draw/cases.ts): answers with the arrows they describe. |

Add a number to run each case that many times, and `--show` to print what the
model said.
