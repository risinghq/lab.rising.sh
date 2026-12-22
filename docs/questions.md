# Practice questions

A practice question is one markdown file in
[`skills/system-design/references/questions/`](../skills/system-design/references/questions).
The site builds a question page at `/problems/<file name>/` and a timed run at
`/problems/<file name>/practice/`. The frontmatter holds the brief and the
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
lesson: url-shortener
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

## The example's diagram

The example design holds one Mermaid diagram. The reader can also open it at
`/problems/<file name>/example/` and change it, so
[`site/src/diagrams/example.ts`](../site/src/diagrams/example.ts) turns it into
the text of the canvas. The build fails on anything else than these forms:

| Part | Forms |
| --- | --- |
| First line | `flowchart LR` |
| Component | `Client`, `A[Name]`, `A[(Store)]`, `A[[Queue]]`, and `A & B` for several |
| Arrow | `-->`, `-.->` and `<-->`, each with an optional `\|label\|` |

`Name: detail` and `Name:<br/>detail` read as `Name (detail)` on the canvas.

## Question fields

| Field | Holds |
| --- | --- |
| `title` | The question's name. |
| `level` | `foundation`, `intermediate` or `advanced`. The question list groups by it. |
| `lesson` | Id of the worked lesson that runs this question end to end. |
| `summary` | One line for the question list. |
| `brief` | The problem as an interviewer states it: who the reader is, what exists today, who calls it, what went wrong and what to design. Every fact a step relies on is here or in the step. A blank line starts a paragraph. |
| `scale` | Headline figures, each a `figure` and a `label`. |
| `functional`, `nonFunctional` | The requirements, listed on the question page. |
| `outOfScope` | What the design leaves out, listed below them. |
| `concepts` | Concept ids from [`references/concepts/`](../skills/system-design/references/concepts). The build fails on an unknown id. |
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

Every step has a `prompt`. It names each topic a required point judges, without
the answer: "Say what a cancel answers when the order has just traded." The
`prompt` of a `deep-dive` step is its scenario with numbers. A step that assumes
one design opens with "Suppose" and describes it, because the reader may have
drawn another.

A step may set `title` and `scenario`. Without a title,
[`site/shared/steps.ts`](../site/shared/steps.ts) supplies one per kind. Give a
`design` step the requirement it walks as its `title`. The rail shows a neutral
name for `design` and `deep-dive` steps until the reader opens them, because the
title gives the requirement away.

## Points

A point is one thing a strong answer covers. [The interview](interview.md) says
how a run uses it.

| Field | Holds |
| --- | --- |
| `id` | Unique within the step. |
| `required` | A required point counts toward the run's score; an optional one only toward the total. |
| `text` | What the answer must cover, phrased so the learner can judge their own answer. The interviewer holds the point open until the reader covers all of it, so it states everything the `answer` relies on. |
| `ask` | What the interviewer asks when the answer lacks the point. Every required point needs one. Aim it at the failure, in the step's own scenario: "Rosa closes her laptop. What makes her seats available again?" |
| `answer` | A model answer, shown when the learner checks the step. |
| `concept` | Optional concept id. A missed required point links to that concept in the summary. |
