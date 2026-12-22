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

Astro keeps rendered Markdown between builds. After a change in
`site/src/markdown/`, run `bunx astro build --force` from `site/`.

## Running the Worker

`bun run dev` serves pages only, so the interviewer, "Draw my answer" and
accounts are off. To run them as well, serve a build with the Worker:

```sh
bun run build
cd site && bunx wrangler dev
```

Put `ANTHROPIC_API_KEY=...` in `site/.dev.vars` to turn the interviewer on, and
`ELEVENLABS_API_KEY=...` to see words appear while you speak. Git ignores that
file.

"Continue with GitHub" needs `GITHUB_CLIENT_ID` and `GITHUB_CLIENT_SECRET`. All
rising.sh sites share the GitHub OAuth app `rising.sh`, which lists the callback
of each site, `https://lab.rising.sh/api/account/github/callback` for the lab. It
has no callback for the local Worker, so try a login there with a test app of
your own. "Continue with GitLab" works the same way, with `GITLAB_CLIENT_ID`,
`GITLAB_CLIENT_SECRET` and a GitLab app `rising.sh` that asks for `openid`.

## Reading the page counts

The counts are in the Analytics Engine dataset `lab_views`, which keeps three
months. Ask it with SQL, with the `cf` command signed in and
`CLOUDFLARE_ACCOUNT_ID` set:

```sh
cf analytics_engine sql query --body "SELECT blob1 AS page,
  SUM(_sample_interval) AS views FROM lab_views
  WHERE timestamp > NOW() - INTERVAL '7' DAY
  GROUP BY page ORDER BY views DESC"
```

| Column | Holds |
| --- | --- |
| `blob1` | The page |
| `blob2` | The site the reader came from, or nothing |
| `blob3` | The country |
| `blob4` | `phone` or `computer` |

Browsers that a script drives and known robots are not counted.

## Deployment

A pull request runs the check and the build. A push to `master` runs the check
again and deploys the Worker, with the built pages as its assets.
[`wrangler.jsonc`](../site/wrangler.jsonc) declares the Worker's bindings. The
keys are the Worker secrets `ANTHROPIC_API_KEY`, `ELEVENLABS_API_KEY`,
`GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET`, `GITLAB_CLIENT_ID` and
`GITLAB_CLIENT_SECRET`.
