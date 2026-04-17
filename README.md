# mudrovacky

Local dashboard + MCP server that tracks personal hobby project progress from markdown notes.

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

```bash
claude mcp add mudrovacky node "$(pwd)/packages/mcp/dist/server.js"
```

Set `MUDROVACKY_NOTES_DIR` in your MCP client's env if different from default.
