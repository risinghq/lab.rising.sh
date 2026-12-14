# Practice questions

A practice question is one markdown file in
[`skills/system-design/references/questions/`](../skills/system-design/references/questions).
The site builds a question page at `/questions/<file name>/` and a timed run at
`/questions/<file name>/practice/`. The frontmatter holds the brief and the
steps; the body is the example design.

The question page keeps the requirements and the example design folded until the
reader has finished a run or asks to see them, because the first two steps ask
for the requirements.
[`site/src/content.config.ts`](../site/src/content.config.ts) checks every
field at build time.

```yaml
---
title: URL shortener
level: foundation
order: 1
summary: Turn long links into short codes and redirect a billion of them fast.
brief: >-
  Design a service that turns a long URL into a short one ...
scale:
  - figure: 1B
    label: links stored
functional:
  - Create a short URL from a long URL.
nonFunctional:
  - A redirect takes well under 100 ms.
outOfScope:
  - Click analytics and reports.
concepts:
  - unique-ids
steps:
  - kind: functional
    minutes: 3
    points:
      - id: create
        required: true
        text: A user turns a long URL into a short one to share.
        ask: What does the person bring, and what do they take away?
        answer: A user pastes a long URL and gets back a short URL with its code.
---

## Creating a link
...
```

## Question fields

| Field | Holds |
| --- | --- |
| `title` | The question's name. |
| `level` | `foundation`, `intermediate` or `advanced`. The question list groups by it. |
| `order` | Position within the level. |
| `summary` | One line for the question list. |
| `brief` | The problem as an interviewer states it. |
| `scale` | Headline figures, each a `figure` and a `label`. |
| `functional`, `nonFunctional` | The requirements, listed on the question page. |
| `outOfScope` | What the design leaves out, listed below them. |
| `concepts` | Concept ids from [`references/concepts/`](../skills/system-design/references/concepts). The build fails on an unknown id. |
| `lesson` | Optional id of a worked lesson that runs this question end to end. |
| `steps` | The run, in order. |

## Steps

Each step has a `kind`, `minutes` and at least one point. The rail groups steps
by phase:

| Phase | Kinds |
| --- | --- |
| Requirements | `functional`, `non-functional` |
| Model | `entities`, `api` |
| Design | `design` |
| Deep dives | `deep-dive` |

A step may set `title`, `prompt` and `scenario`. Without them,
[`site/shared/steps.ts`](../site/shared/steps.ts) supplies a title
and a prompt per kind. Give a `design` step the requirement it walks as its
`title`, and a `deep-dive` step its scenario with numbers as its `prompt`. The
rail shows a neutral name for both until the reader opens the step, because the
title gives the requirement away.

A step has three stages:

1. **Answer.** The reader writes with the prompt and the brief in view.
2. **Interview.** An AI interviewer reads the answer and asks about one open
   required point at a time: first a question, then a hint. After that the
   point is missed. A question must not contain its own answer.
3. **Check.** The points and their model answers appear below the answer. The
   points the interviewer heard are ticked, each with the reader's own words as
   evidence. The reader can change any tick.

The interviewer is [`site/worker`](../site/worker), which sends the answer to
Claude and keeps no copy. It needs the Worker secret `ANTHROPIC_API_KEY` and has
a daily budget, set in [`meter.ts`](../site/worker/meter.ts). Without the key,
past the budget, or under `bun run dev`, the second stage lists the `ask` of
every required point instead, the reader improves the answer and ticks the
points alone, and can copy a prompt that makes their own AI assistant the
interviewer. The prompt carries
[the interviewer's rules](../skills/system-design/references/interview/rules.md)
and the step's points.

The interviewer holds a point open until the reader covers all of its `text`, so
`text` must state everything the model `answer` relies on. After a change to the
judge's prompt or model, run `bun run eval:interview`: it scores the interviewer
against marked answers in
[`site/eval/interview/cases.ts`](../site/eval/interview/cases.ts).

`design` and `deep-dive` steps take a diagram as well as text. The reader adds
components, connects them by dragging, names the arrows and moves the
components. The run keeps the diagram as text, one line per arrow, and the
reader can edit that text instead:

```text
Client -> Service: POST /links
Service -> Cache -> Database
[Queue]
```

"Draw my answer" reads the arrows out of the reader's sentences. Every name,
label and quote of an arrow must be in the reader's words, so the drawing shows
the design they described and never the model answer. The reader picks the arrows
to add. After a change to its prompt or model, run `bun run eval:draw`.

A line in square brackets is a component with no arrow yet. A run draws one
diagram from the text of every such step so far. The interviewer reads this
text, so where a component stands on the screen never changes the result.

## Points

A point is one thing a strong answer covers. The interviewer or the learner
ticks it after the step is written.

| Field | Holds |
| --- | --- |
| `id` | Unique within the step. |
| `required` | A required point counts toward the run's score; an optional one only toward the total. |
| `text` | What the answer must cover, phrased so the learner can judge their own answer. |
| `ask` | What the interviewer asks when the answer lacks the point. Every required point needs one. Aim it at the failure, in the step's own scenario: "Rosa closes her laptop. What makes her seats available again?" |
| `answer` | A model answer, shown when the learner checks the step. |
| `concept` | Optional concept id. A missed required point links to that concept in the summary. |
