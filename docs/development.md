# Development

[mise](https://mise.jdx.dev) installs the tools that [`mise.toml`](../mise.toml)
pins. Run `bun install` once, then run every command from the repository root:

| Command | Does |
| --- | --- |
| `bun run dev` | Serves the pages at `http://localhost:4321` and reloads them on a change. |
| `bun run build` | Writes the static site to `site/dist`. |
| `bun run check` | Checks format and types, runs every test and scans for secrets. |
| `bun run fix` | Formats the files in `site/`. |
| `bun run eval:interview`, `bun run eval:draw` | Score the model. They cost money: see [The interview](interview.md#scoring-the-model). |

## Running the Worker

`bun run dev` serves pages only, so the interviewer, "Draw my answer" and
accounts are off. To run them as well, serve a build with the Worker:

```sh
bun run build
cd site && bunx wrangler dev
```

Put `ANTHROPIC_API_KEY=...` in `site/.dev.vars` to turn the interviewer on. Git
ignores that file.

## Deployment

A pull request runs the check and the build. A push to `master` runs the check
again and deploys the Worker, with the built pages as its assets.
[`wrangler.jsonc`](../site/wrangler.jsonc) declares the Worker's bindings. The
key is the Worker secret `ANTHROPIC_API_KEY`.
