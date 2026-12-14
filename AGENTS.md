# Rules for agents

Read [docs/README.md](docs/README.md) for the manual.

- Run `bun run check` and `bun run build` before you finish a change.
- Text about system design goes in `skills/system-design/`, not in a page. The
  site and the installed skill read the same files.
- `site/shared/` imports nothing from Astro, the DOM or the Worker.
- `experiments/collaborative-editor/src/crdt/` runs in the browser. It uses
  nothing a browser lacks.
- Run the matching eval after a change to a prompt or to the model. It costs
  money, so ask first.
- Keep TypeScript at version 6.
- Text a reader sees says what they get or must do. It does not describe how the
  lab works inside.
- The project is in development. Change an address, a format or a stored shape
  outright, with no redirect and no support for the old one.
