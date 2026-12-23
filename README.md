# lab.rising.sh

System-design lessons, interview practice and measured experiments, served at
[lab.rising.sh](https://lab.rising.sh). The same lessons install as a skill for
a coding agent:

```sh
npx skills add risinghq/lab.rising.sh --skill system-design
```

To run the site on your machine, at `http://localhost:4321`:

```sh
bun install
bun run dev
```

The site has these sections:

- **Learn.** The design method, worked lessons, and concept pages with diagrams
  and numbers.
- **Practise.** Interview questions worked step by step with a time limit, with
  a live diagram, an interviewer's questions on each answer, a checklist and an
  example design. Past attempts stay in the history.
- **Drills.** Five questions on each design. Some also have a small system
  to size, break and repair in the browser.
- **Experiments.** Design problems built and measured.
- **Account.** Optional. GitHub, GitLab or a passkey keeps the attempts and drills on every
  device.

The [manual](docs/README.md) covers the code, the commands and the file formats.
