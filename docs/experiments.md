# Experiments

An experiment is a Bun workspace in [`experiments/ID/`](../experiments). Its
`README.md` is the page at `/problems/ID/experiment/`, and an optional `agent-design.md`
is the page at `/problems/ID/experiment/design/`. `question` in the frontmatter names the
question the experiment tests, which links it from that lesson.

Each experiment takes a design problem through the same five stages:

1. **Brief.** The problem as given, with its source.
2. **Design.** Our design, written before any reference answer is read.
3. **Build.** A small working implementation and a load test of the case the
   brief describes.
4. **Comparison.** The reference design, where it differs, and which choice the
   measurements support.
5. **What we learned.** One or two sentences that change how we build.

The scripts in each `package.json` run its measurements. Run them from the
experiment's folder, such as `bun run simulate` in `experiments/rate-limiter`.
Some benches read `POSTGRES_BIN`, `BENCH_DIR` or `SITTINGS`, which
[`.env.example`](../.env.example) describes.
