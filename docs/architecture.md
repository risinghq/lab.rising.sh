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

## The data flow

| From | To | What a reader of it may rely on |
| --- | --- | --- |
| Markdown in the skill and the experiments | The build | Every file has the fields that [`content.config.ts`](../site/src/content.config.ts) names, and every concept id exists. Anything else fails the build. |
| The build | The browser | Static pages. They work with no Worker, except the interviewer, the drawing and accounts. |
| The build | The Worker | `/problems/ID/question.json` holds the question that the page shows, so the interviewer judges by the same points. |
| The reader | The browser's storage | Every answer is saved here first. One module writes each kind of record: [`practice/store.ts`](../site/src/practice/store.ts) and [`drills/store.ts`](../site/src/drills/store.ts). |
| The browser | Claude, through the Worker | The call is inside the pace and the budget, and its input has been checked. |
| Claude | The browser, through the Worker | A met point and a drawn arrow each quote the reader's own words. The Worker drops one that does not. |
| The browser's storage | The account, and back | Both sides merge with the same function, so they end equal in whatever order the copies arrive. |
| A built page | Its share image | [`share/images.ts`](../site/src/share/images.ts) draws the title and the description that the page's own head holds. A listed page without a description fails the build. |
| An opened page | The page counts, through the Worker | [`view.ts`](../site/worker/view.ts) writes one row: the page, the site before it, the country, and phone or computer. The page exists, and nothing in the row says who the reader is. |

## From a file to a page

| File | Page |
| --- | --- |
| `references/questions/ID.md` | `/problems/ID/`, `practice/` below it for the timed run, and `example/` for the example's diagram, open to changes |
| `references/lessons/ID.md` | `/problems/ID/lesson/` |
| `references/further/ID.md`, more deep dives for a lesson | `/problems/ID/further/` |
| `references/quizzes/ID.md` | `/problems/ID/drill/`, the quiz before the drill |
| `references/reviews/ID.md` | `/problems/QUESTION/review/`, a design with faults to find |
| `experiments/ID/README.md` | `/problems/ID/experiment/` |
| `references/concepts/ID.md` | `/concepts/ID/` |
| `references/plans/five-days.md` | `/problems/five-days/`, a route through five of the problems |
| `references/primers/start.md` | `/problems/start/`, the parts of a web service, for a new reader |
| `references/primers/first-design.md` | `/problems/start/design/`, a small design to read before the first lesson |
| `SKILL.md` | `/problems/method/` |

One id names one problem everywhere: `url-shortener` is a lesson, a question, a
quiz, a drill and an experiment. A quiz takes its title from the lesson with its
id. A quiz without a lesson has a `topic` block with its own title. A drill
without a problem, and a review of several questions, are at
`/problems/across/ID/`, and `/problems/across/` lists them.

A reader comes with a problem, so everything about one problem is under its
address, and `/problems/` is the only list of problems.
[`ProblemTabs.astro`](../site/src/components/problem/ProblemTabs.astro) puts the
same tabs on each page of a problem. A page without the tabs starts with a link
to the page above it, named after that page. A concept serves many problems, so
it has its own section. [`shared/addresses.ts`](../site/shared/addresses.ts) owns every
address: the pages, the links in Markdown and the Worker take them from there.

[`words.ts`](../site/src/words.ts) holds the technical words and their meanings.
`/concepts/words/` lists them, the search shows the meaning of one, and
[`markdown/words.ts`](../site/src/markdown/words.ts) makes the first use of each
word in a lesson or a concept a button that opens it.

The lesson list in [`SKILL.md`](../skills/system-design/SKILL.md) is the
learning path. [`path.ts`](../site/src/path.ts) reads its order, takes each
lesson's level from its question, and marks a concept as new in the first
lesson whose question names it. The list also names each problem. The build fails
when the list misses or repeats a problem, when a problem has no lesson,
question, quiz or experiment, when one of them has another title, or when a
lesson comes after a harder one. Lessons, questions, drills and experiments all
follow that order.

The drills are TypeScript, in [`src/drills/`](../site/src/drills), one file for
each system. `sims.test.ts` tries every setup of every system: the first one
must fail, one must pass, and each check must decide something.

The plugins in [`src/markdown/`](../site/src/markdown) split a lesson into steps
and point links between files at the pages the files become. The markdown stays
readable on GitHub because of that. A diagram reaches the page as its source, and
[`diagrams/draw.ts`](../site/src/diagrams/draw.ts) draws it in the browser.

The demo on `/concepts/crdts/` runs the experiment's own code,
[`src/crdt/`](../experiments/collaborative-editor/src/crdt). No other page
imports from an experiment.

## A practice run

[`practice/session.ts`](../site/src/practice/session.ts) holds the open run and
is its only writer. Each part of the page is a custom element that subscribes to
it. [The interview](interview.md) describes what the reader sees.

When the reader submits a step, the browser posts the answer to
`/api/interview`:

1. [`worker/index.ts`](../site/worker/index.ts) routes the call.
2. [`paid-call.ts`](../site/worker/paid-call.ts) guards it. It paces each
   address, has the input checked, and asks [`meter.ts`](../site/worker/meter.ts)
   for the visitor's and the site's budget of the day.
3. [`interview/request.ts`](../site/worker/interview/request.ts) checks what was
   sent.
4. [`interview/judge.ts`](../site/worker/interview/judge.ts) writes the prompt
   and reads the reply.
5. [`claude.ts`](../site/worker/claude.ts) makes the call and prices it.

"Draw my answer" posts the same words to `/api/draw`, behind the same guard and
the same budget. [`draw/arrows.ts`](../site/worker/draw/arrows.ts) asks the model
for arrows.

The diagram is text. [`shared/diagram.ts`](../site/shared/diagram.ts) reads it
and edits it, [`practice/editor.ts`](../site/src/practice/editor.ts) holds the open
diagram, what is selected in it and the changes to undo, and
[`DiagramDrawing.astro`](../site/src/components/practice/DiagramDrawing.astro)
draws it. The editor saves through the sheet that the page opens: a run's sheet
writes to the session, and the example's sheet lives in memory and is never
saved.

## Accounts

An account keeps the reader's runs and drills on all their devices. It is opened
by a passkey or by a login at GitHub or GitLab, so the lab stores no email, no name and no
password. Of a login it keeps the provider and the number of the user there.

Each account is one Durable Object,
[`account/account.ts`](../site/worker/account/account.ts), with its own SQLite
database. It holds the passkeys, the logins, a hash of each signed-in browser's token, and
the records. [`account/handler.ts`](../site/worker/account/handler.ts) has the
routes: the ones that sign a browser in are paced for each address, and the rest
need the cookie.

[`account/login.ts`](../site/worker/account/login.ts) runs a login. The browser
leaves with a cookie that holds a ticket, and only that browser can finish. A
login that opens no account yet makes one only after the reader accepts, so a
reader with a passkey account can connect the login to it instead. A `Claim`
object for each user of a provider names the account that the login opens. The
account has the last word: when it no longer lists the login, the claim is free.

[`account/sync.ts`](../site/src/account/sync.ts) exchanges changes with the
account after the reader stops writing. `mergeRecords` in
[`shared/records.ts`](../site/shared/records.ts) joins two copies of a record:

- A run is merged step by step, and the later change of a step wins.
- A star is never lost.
- A deleted run stays deleted. The browser sends a deletion only when the reader
  asked for one, never because a run is missing.

## State that two actors can change at once

**The meter** is one object for the whole site, with one row for the UTC day and
one row for each visitor of that day.

- The first call of a day deletes the rows of the day before.
- A call is admitted while the day's cost is under the budget and the visitor is
  within their calls.
- The cost is added after the reply. Calls admitted at the same moment can
  therefore take the day slightly past its budget.

**A ticket** is one object: the challenge of a passkey prompt, a login on its way
to GitHub or GitLab and back, or a link for another device. Its id is the secret.

- `issued` becomes `taken` when it is read, which also deletes it, or `expired`
  when its alarm rings.
- A taken, expired or invented ticket gives the same answer: nothing.

**An account** is `absent`, then `open` from its first passkey or login, then `removed`,
which is the same as absent.

- The last way in, a passkey or a login, cannot be removed while the account is
  open.
- A session ends when the reader signs it out, when it is not used for 180 days,
  or when 20 newer ones exist.
- Each changed record takes the next number of the account. A browser asks for
  what is above the last number it saw, so it misses no change.

**A run** can be open in two tabs or on two devices.

- A change made elsewhere is merged into the open run.
- A run deleted elsewhere closes the page that shows it.
- A step's interview is `idle`, `waiting` or `failed`. The browser does not save
  this, so a reload returns it to `idle`.
