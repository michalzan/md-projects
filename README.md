# mudrovacky

Local dashboard + MCP server that tracks personal hobby project progress from markdown notes.

![Dashboard](docs/images/dashboard.png)

## Install

```bash
npm install
npm run build
```

## Run

```bash
MUDROVACKY_NOTES_DIR=~/git/michalzan/notes npm start
```

Open http://localhost:4321

## Commands

| Command | Effect |
|---|---|
| `npm install` | Install all workspaces |
| `npm run dev` | Watch mode web server (auto-reload) |
| `npm run build` | Compile all packages |
| `npm start` | Run compiled web server |
| `npm run mcp` | Run compiled MCP server (for `mcp inspector`) |
| `npm test` | Run vitest across all packages |
| `npm run typecheck` | tsc --noEmit across all packages |

## Environment variables

| Variable | Default | Purpose |
|---|---|---|
| `MUDROVACKY_NOTES_DIR` | `~/git/michalzan/notes` | Notes root to scan |
| `MUDROVACKY_PORT` | `4321` | Web server port |
| `ANTHROPIC_API_KEY` | — | Reserved for future AI features |

## MCP registration

Run `npm run build` first.

```bash
claude mcp add mudrovacky node "$(pwd)/packages/mcp/dist/server.js"
```

Set `MUDROVACKY_NOTES_DIR` in your MCP client's env if different from default.

## Discovery tuning

Discovery walks `MUDROVACKY_NOTES_DIR` and treats each "leaf" directory with markdown as a project. Most "component" subdirectories (`docs/`, `drafts/`, `computation/`, etc.) are skipped via a built-in blacklist.

If a project has its own non-blacklisted component subdirs that you do NOT want surfaced as separate projects, add them to a `.mudrovackyignore` in the root of your notes directory. Gitignore-style globs.

Example (`~/git/michalzan/notes/.mudrovackyignore`):

```
# vulcan-bobber-project's components have their own research.md each;
# exclude them so the project itself is the unit, not each component.
bikes/vulcan-bobber-project/ecu
bikes/vulcan-bobber-project/ergonomics
bikes/vulcan-bobber-project/exhaust
bikes/vulcan-bobber-project/intake
bikes/vulcan-bobber-project/rear-bobber
bikes/vulcan-bobber-project/suspension
```

## Troubleshooting

- **"No workspaces found"** when running `npm run build` at root: run `npm install` first to link workspaces into `node_modules`.
- **Dashboard empty** after editing a file: chokidar uses `awaitWriteFinish` (200ms). If your editor writes in multiple bursts, give it a second. Reload the page to re-fetch the initial snapshot.
- **`tsc -b --noEmit` errors about composite references**: per-package `typecheck` scripts use `tsc --noEmit -p tsconfig.json` (without `-b`) to avoid the incompatibility with composite project references.
