# Architecture

The lab is a static site with a small Worker behind `/api/`. Its text lives in
the [`system-design`](../skills/system-design) skill, so an agent that installs
the skill reads what the site shows.

| Folder | Holds |
| --- | --- |
| [`skills/system-design/`](../skills/system-design) | Every lesson, concept, question and quiz, as markdown. |
| [`experiments/`](../experiments) | One Bun workspace per experiment: the report, the code and the results. |
| [`bench-kit/`](../bench-kit) | What the experiments' load tests share. |
| [`site/src/`](../site/src) | The pages and what runs in the browser. |
| [`site/worker/`](../site/worker) | What runs on the server. |
| [`site/shared/`](../site/shared) | Rules that the page and the Worker must agree on. It uses no browser and no Worker API. |
| [`site/eval/`](../site/eval) | Marked answers that score what the model does: the interview and the drawing. |

## From a file to a page

[`content.config.ts`](../site/src/content.config.ts) names every collection and
the fields its files must have. A wrong field or an unknown concept fails the
build.

| File | Page |
| --- | --- |
| `references/concepts/ID.md` | `/concepts/ID/` |
| `references/lessons/ID.md` | `/lessons/ID/` |
| `references/questions/ID.md` | `/questions/ID/` and `/questions/ID/practice/` |
| `references/quizzes/ID.md` | `/drills/ID/`, the quiz before the drill |
| `experiments/ID/README.md` | `/experiments/ID/` |

One id names one problem everywhere: `url-shortener` is a lesson, a question, a
quiz, a drill and an experiment, and the pages link to each other by it. A quiz
takes its title from the lesson with its id. A quiz without a lesson has a
`topic` block with its own title and group.

The builds are TypeScript, in [`src/drills/`](../site/src/drills), one file for
each drill that has one. `sims.test.ts` tries every setup of every build: the
first one must fail, one must pass, and each check must decide something.

The plugins in [`src/markdown/`](../site/src/markdown) turn plain markdown into
the page: they draw the diagrams at build time, split a lesson into steps and
point links between files at the pages the files become. The markdown stays
readable on GitHub because of that.

The demo on `/concepts/crdts/` runs the experiment's own code,
[`src/crdt/`](../experiments/collaborative-editor/src/crdt), so that folder uses
nothing a browser lacks. No other page imports from an experiment.

## A practice run

[`practice/session.ts`](../site/src/practice/session.ts) holds the run. Each
part of the page is a custom element that subscribes to it, and
[`practice/store.ts`](../site/src/practice/store.ts) saves it in the browser.

When the reader submits a step, the browser posts the answer to
`/api/interview`:

1. [`worker/index.ts`](../site/worker/index.ts) routes the call.
2. [`paid-call.ts`](../site/worker/paid-call.ts) guards it. It paces each
   address, and [`meter.ts`](../site/worker/meter.ts), a Durable Object, checks
   the visitor's and the site's budget for the day.
3. [`interview/request.ts`](../site/worker/interview/request.ts) checks what was
   sent.
4. [`interview/judge.ts`](../site/worker/interview/judge.ts) writes the prompt
   and reads the reply. It drops a claim whose quote is not in the answer.
5. [`claude.ts`](../site/worker/claude.ts) makes the call and prices it.

Any failure, and any call past the budget, gives the reader the self-check list
instead. The run never waits on the interviewer.

"Draw my answer" posts the same words to `/api/draw`, behind the same guard and
the same budget. [`draw/arrows.ts`](../site/worker/draw/arrows.ts) asks the model
for arrows and drops each one whose words the reader did not write. The diagram
itself is text: [`shared/diagram.ts`](../site/shared/diagram.ts) reads it and
edits it, and `practice/editor.ts` draws it.

## Accounts

Everything works without an account. An account keeps the reader's runs and
drills on all their devices. It is opened by a passkey, so the lab stores no
email, no name and no password.

Each account is one Durable Object,
[`account/account.ts`](../site/worker/account/account.ts), with its own SQLite
database. It holds the passkeys, a hash of each signed-in browser's token, and
the records. [`account/handler.ts`](../site/worker/account/handler.ts) has the
routes: the ones that sign a browser in are paced for each address, and the rest
need the cookie. A passkey prompt and a link for another device are tickets,
[`ticket.ts`](../site/worker/ticket.ts): they work once and expire.

The browser writes to its own storage first, so a run works offline.
[`account/sync.ts`](../site/src/account/sync.ts) then exchanges changes with the
account. Both sides merge two copies of a record with the same function,
`mergeRecords` in [`shared/records.ts`](../site/shared/records.ts), so they end
equal in whatever order the copies arrive:

- A run is merged step by step, and the later change of a step wins.
- A star is never lost.
- A deleted run stays deleted. The browser sends a deletion only when the reader
  asked for one, never because a run is missing.

## Deployment

A pull request runs `bun run check` and `bun run build`. A push to `master` runs
the check again and deploys the Worker with the built pages as its assets.
[`wrangler.jsonc`](../site/wrangler.jsonc) declares the bindings and
[`public/_redirects`](../site/public/_redirects) keeps old addresses working.
