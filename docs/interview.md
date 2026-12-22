# The interview

Each step of a practice run has three stages, and the page shows one at a time.
Once the interview starts, the prompt and the answer fold behind one button. On
a phone the brief, the diagram and the button for the checklist fold behind it
too, so the screen holds only the question and the reply.

1. **Answer.** The reader writes with the prompt and the brief in view. On a
   phone a new run opens on the brief alone. Each step then shows its prompt and
   the answer box, with the brief folded above them.
2. **Interview.** An AI interviewer reads the answer and asks about one open
   required point at a time: first a question, then a hint. After that the
   point is missed. A question must not contain its own answer. The page shows
   the open question and how many points are covered. A hint makes sense alone,
   and the same button shows the question and the reply it builds on.
3. **Check.** The required points the reader missed come first, and the model
   answer of the first one is open. The points the interviewer heard are ticked,
   each with the reader's own words as evidence. A point that the words only
   touch says what they leave open. The reader can change any tick.

The interviewer is Claude, called by [`site/worker`](../site/worker), which keeps
no copy of the answer.

The interviewer and the other Claude calls share one daily budget. Speech has its
own, so speaking never uses up the interviewer. Both are set in
[`meter.ts`](../site/worker/meter.ts).

## Speaking

The reader can speak or type an answer, a reply or a change to the diagram. The
words appear in the text box while the reader speaks:

1. The Worker issues a token that opens one live session, and the browser sends
   the sound straight to ElevenLabs with it. The key stays in the Worker.
2. When no live session opens, the browser sends the whole recording to the
   Worker, and a speech model on Workers AI writes it down after the reader
   stops. The Worker keeps no copy.

A spoken answer then becomes short points. The buttons that send an answer wait
for them, since sending locks the text. A sentence that corrects an earlier
point changes that point and adds no second one. The reader can put the exact
words back. When this step fails, the exact words stay in the box.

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

The reader can also say or type a change, such as "rename the cache to Redis".
The model returns a list of edits, and the page applies them to the diagram.
Undo takes the whole change back.

## Scoring the model

Run the matching eval after a change to a prompt or to the model. Each one needs
`ANTHROPIC_API_KEY`, from the environment or from `.env`, and calls the paid API.

| Command                  | Scores against                                                                              |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `bun run eval:interview` | [`eval/interview/`](../site/eval/interview): answers with the points they meet and miss.    |
| `bun run eval:draw`      | [`draw/cases.ts`](../site/eval/draw/cases.ts): answers with the arrows they describe.       |
| `bun run eval:points`    | [`points/cases.ts`](../site/eval/points/cases.ts): speech with the points it should become. |
| `bun run eval:edit`      | [`edit/cases.ts`](../site/eval/edit/cases.ts): commands with the diagram they should leave. |

Add a number to run each case that many times, and `--show` to print what the
model said.
