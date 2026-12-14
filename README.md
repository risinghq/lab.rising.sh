# lab.rising.sh

System-design lessons, interview practice and measured experiments, served at
[lab.rising.sh](https://lab.rising.sh). The same lessons install as a skill for
a coding agent:

```sh
npx skills add risinghq/lab.rising.sh --skill system-design
```

The site has these sections:

- **Learn.** The design method, a worked lesson for each practice question, and
  concept pages with diagrams and numbers.
- **Practise.** Interview questions worked step by step against the clock,
  with a live diagram, an interviewer's questions on each answer, a checklist
  and an example design.
- **Drills.** Five questions on each of 27 designs. Some also have a small system
  to size, break and repair in the browser.
- **Experiments.** Design problems built and measured.
- **History.** Past practice attempts.
- **Account.** Optional. A passkey keeps the attempts and drills on every device.

## Run it

[mise](https://mise.jdx.dev) installs the tools that `mise.toml` pins.

```sh
bun install
bun run dev     # the site at http://localhost:4321
bun run check   # format, types, every test and a scan for secrets
bun run build   # the static site, into site/dist
```

## Experiments

Each experiment takes a design problem through the same five stages:

1. **Brief.** The problem as given, with its source.
2. **Design.** Our design, written before any reference answer is read.
3. **Build.** A small working implementation and a load test of the case the
   brief describes.
4. **Comparison.** The reference design, where it differs, and which choice
   the measurements support.
5. **Lesson.** One or two sentences that change how we build.

They are in [`experiments/`](experiments), and the site lists them at
[lab.rising.sh/experiments](https://lab.rising.sh/experiments/).

## Documentation

- [docs/architecture.md](docs/architecture.md): where everything is, and how a
  page and an interviewer's question come about.
- [docs/questions.md](docs/questions.md): the format of a practice question.
