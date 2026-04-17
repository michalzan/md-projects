# Mudrovacky — Project Tracker Design

**Date:** 2026-04-16
**Status:** Design approved, ready for implementation plan

---

## 1. Purpose

Local always-on dashboard that tracks progress of personal hobby projects documented in `~/git/michalzan/notes/`. The dashboard runs on a dedicated external monitor. The same process exposes an MCP server that Claude Code can use to read project state and perform structured writes (build-log entries, status changes, issue tracking, etc.).

**Single source of truth:** the markdown files under `notes/`. The app is read-only over the file tree for display; writes go through MCP and edit markdown directly.

---

## 2. Core decisions

| Decision | Choice | Reason |
|---|---|---|
| Project unit | Hybrid tree (domain → optional sub-domain → project) with auto-discovery | User keeps no enforced convention; appka musí sama nájsť projekty |
| Source of truth | Markdown only | Portable, GitHub-readable, no DB drift |
| Status signals | phase, last activity, checkbox progress, next action, recent build-log entry, open issues | Matches existing CLAUDE.md conventions in notes |
| MCP scope | Read + writes + side actions | User specifically wants richer tooling |
| UI scope | Dashboard only (no detail pages) | Always-on monitor; detail = open MD in editor |
| Tech stack | TypeScript + Hono + vanilla frontend | Mature MCP SDK, minimal build step, single-host runtime |
| Refresh model | chokidar fs watcher + SSE | Instant reaction to MCP edits; quiet when idle |
| Startup | Manual (`npm start`) | User-controlled, simpler than launchd |
| Visual style | Dense Dark, with Light toggle persisted in `localStorage` | Readable from distance; user preference |

---

## 3. Architecture

Two independent Node processes sharing a TypeScript core library. No inter-process communication: MCP writes to markdown, web server's chokidar sees the change, dashboard updates via SSE.

```
mudrovacky/
├── package.json              # npm workspaces root
├── tsconfig.base.json
├── README.md                 # install, commands, env vars
├── .gitignore
└── packages/
    ├── core/                 # pure TS (discovery, parser, writer, types)
    │   ├── src/
    │   │   ├── discovery.ts
    │   │   ├── parser.ts
    │   │   ├── writer.ts
    │   │   ├── types.ts
    │   │   └── index.ts
    │   └── test/
    ├── web/                  # Hono + chokidar + static frontend
    │   ├── src/
    │   │   ├── server.ts
    │   │   ├── watcher.ts
    │   │   └── routes.ts
    │   └── public/
    │       ├── index.html
    │       ├── app.ts        # compiled to static/app.js
    │       └── theme.css
    └── mcp/                  # @modelcontextprotocol/sdk stdio server
        ├── src/
        │   └── server.ts
        └── test/
```

**Rationale for two processes:**

- Web server is long-running (manually started, stays up on the monitor)
- MCP server is spawned per-session by Claude Code over stdio
- They must not be coupled; a Claude Code crash should not take down the dashboard and vice versa
- Shared state is unnecessary because markdown is the source of truth — both processes re-read from disk when they need to know something

---

## 4. Data model

```typescript
// packages/core/src/types.ts

export type Project = {
  id: string;              // e.g. "physics/quantum-synthesis/spectral-edge-anomaly"
  name: string;            // leaf directory name
  domain: string;          // top-level directory under notes/
  subdomain?: string;      // optional intermediate (e.g. "quantum-synthesis")
  path: string;            // absolute filesystem path
  files: string[];         // relative paths to .md files directly inside the project
  status: ProjectStatus;
};

export type ProjectStatus = {
  phase?: string;
  lastActivity: Date;
  checkboxes?: { done: number; total: number };
  nextAction?: string;
  recentBuildLog?: { date: string; preview: string };
  openIssues?: number;
};
```

All `ProjectStatus` fields except `lastActivity` are optional. The UI renders only what is present — missing data means the file simply didn't include that signal.

**Note on `id` for domain-as-project entries:** when a top-level domain is itself a project (e.g. `heat-pump`, `talks`, `assistant`), the id repeats the segment: `heat-pump/heat-pump`. This is intentional — the first segment is always the domain, the second is always the project name, even when they coincide.

---

## 5. Discovery

**Heuristic (recursive walk of `notes/`):**

A directory is a **project** (leaf) iff:

1. It contains `.md` content either directly or transitively through blacklisted subdirectories, AND
2. It has no non-blacklisted subdirectory that itself contains `.md` content.

A directory that has at least one non-blacklisted subdirectory with `.md` content is a **container** (domain or sub-domain); recursion continues into its children.

**Blacklist** (directory names skipped when deciding containership):

```
docs, assets, resources, references, sources, plan,
session-notes, build-log, kicad, .venv, drafts,
output, tex, analysis, analytics, computation, images
```

**Escape hatch:** `.mudrovackyignore` in the `notes/` root — gitignore-style globs that unconditionally exclude paths from discovery. Used when a future non-blacklisted subfolder confuses the heuristic and user wants to force a verdict without renaming.

**Applied to current `notes/`** the heuristic discovers 16 projects:

- `assistant/assistant` (plan/ blacklisted)
- `bikes/vulcan-bobber-project` (component subdirs have no `.md`)
- `digital-content/recommendation-engine`
- `gamedev/power-cycle`
- `guitar/marshall-rebuild`
- `guitar/pedals/dirty-violin-pedal`
- `guitar/pedals/fuzz-pedal`
- `guitar/pedals/white-voicing-pedal`
- `heat-pump/heat-pump`
- `physics/quantum-synthesis/boundary-of-time` (drafts/, computation/ blacklisted)
- `physics/quantum-synthesis/resolution-theorem`
- `physics/quantum-synthesis/spectral-edge-anomaly`
- `physics/quantum-synthesis/thermal-time`
- `talks/talks`
- `wargaming/trench-crusade`
- `wargaming/wh40k`

---

## 6. Parsing (signal extraction)

All parsers are **best-effort**: on miss, the field is `undefined` and the UI omits that row. Never crash.

| Signal | Rule |
|---|---|
| **phase** | Parse `Status:` line in project's `README.md` (or a file named like the project, or `tech-spec.md`). Fallback: lookup project name in the `\| Project \| Domain \| Status \|` table inside `notes/CLAUDE.md`. |
| **lastActivity** | `max(mtime)` across project's own `.md` files. Do not descend into sub-directories — component subdirs are implementation detail. |
| **checkboxes** | Across all project `.md` files: count `- [x]` (done) vs `- [ ]` (pending). Return `{done, total}` only if total > 0. |
| **nextAction** | First `- [ ]` encountered (in `build-log.md` first, then `README.md`, then alphabetical). If no checkboxes, first bullet under a heading matching `Next steps`, `TODO`, `Next`, or `Plan`. |
| **recentBuildLog** | In `build-log.md` find the last heading with a date (`## YYYY-MM-DD` or `### YYYY-MM-DD`) and take first ~120 chars of the body below it. |
| **openIssues** | Find pipe-table whose header contains `Issue` or `Problem`. Count rows where the `Solution` / `Resolution` cell is empty or `-`. |

**Caching:** the web process keeps the full `Project[]` in memory. On a file change event, chokidar tells the watcher which file; the watcher re-discovers (only if the path is new/deleted) and re-parses only the affected project.

---

## 7. Web server

**Process:** `node packages/web/dist/server.js`, default port `4321` (override via `MUDROVACKY_PORT`).

**Hono routes:**

| Method | Path | Body |
|---|---|---|
| GET | `/` | `index.html` |
| GET | `/static/*` | CSS, JS, fonts |
| GET | `/api/projects` | `{ projects: Project[] }` |
| GET | `/api/sse` | text/event-stream — server-sent updates |

**SSE message types:**

```typescript
type SSEMessage =
  | { type: "project-updated", project: Project }
  | { type: "project-added",   project: Project }
  | { type: "project-removed", id: string }
  | { type: "ping" };           // every 20s keepalive
```

**File watching:** chokidar on `MUDROVACKY_NOTES_DIR` with `ignoreInitial: true`, `awaitWriteFinish: { stabilityThreshold: 200 }`, and ignoring blacklist directory names + `.git`. Batch window 200 ms — changes within the window coalesce into one re-parse.

**Frontend:**

- `index.html` — semantic HTML skeleton (header + `<main>` containing one `<section>` per domain)
- `app.ts` compiled to `static/app.js` — connects `/api/sse`, mutates DOM by `data-project-id`, handles theme toggle
- `theme.css` — `:root` dark-mode palette, `[data-theme="light"]` overrides. Toggle persists to `localStorage.theme`
- No framework, no build-time bundling beyond `tsc`

**Dashboard layout (Dense Dark):**

- Header: `mudrovacky · N projects · synced · HH:MM:SS` + theme toggle (top-right)
- Main: one section per top-level domain. Within domain: cards grid (CSS Grid, `auto-fill`, `minmax(220px, 1fr)`). Sub-domain rendered as a `↳` sub-heading above its cards
- Card anatomy (~220×130 px): left border color = phase bucket; name (bold); phase label; progress bar (if checkboxes); next action (→ prefix); issues + last activity footer
- Click on card: opens project's MD directory in the user's editor. Concrete mechanism (e.g. `open -a 'Visual Studio Code'`, `code` CLI, or OS default) decided in implementation plan.

---

## 8. MCP server

**Process:** stdio, registered via `claude mcp add mudrovacky node /abs/path/to/packages/mcp/dist/server.js` or equivalent user-level MCP config entry. Imports `core/` directly — no HTTP to the web server.

**Environment:**

- `MUDROVACKY_NOTES_DIR` — required, path to notes root

**Tools:**

| Tool | Args | Effect |
|---|---|---|
| `list_projects` | `{ filter?: { domain?, phase? } }` | Return all projects + their `ProjectStatus`. |
| `get_project` | `{ id }` | Return `Project` with full file list. |
| `read_project_file` | `{ id, file }` | Read an `.md` under the project (path-traversal guarded). |
| `append_build_log_entry` | `{ id, text, date? }` | Append `### YYYY-MM-DD\n\n{text}\n` to `build-log.md`. Create the file with `# Build Log` header if missing. Default date = today. |
| `toggle_checkbox` | `{ id, file, line }` | Flip `- [ ]` ↔ `- [x]` at that 1-based line number. Validates line actually matches a checkbox before writing. |
| `set_status` | `{ id, phase }` | Replace the `Status:` line (or insert one under the project's top heading). |
| `add_issue` | `{ id, file?, problem, solution? }` | Append a row to the issues table. Create the table with header `\| Date \| Problem \| Solution \|` if missing. Today's date pre-filled. |
| `mark_project_inactive` | `{ id, reason? }` | Side action: `set_status(id, "Inactive")` + append a dated note to `README.md` under `## Status history`. |
| `archive_dead_end` | `{ id, file, line_range, reason? }` | Side action: wrap line range in `~~...~~` (per CLAUDE.md dead-end convention). |
| `bump_version` | `{ id, file, new_version }` | Side action: for `design-vX.md` style files — rename file to `design-v{new_version}.md`, update any internal version metadata. |

**Guarantees:**

- All writes are atomic (write to `.tmp`, then `rename`)
- Path traversal guard: resolved path must stay under `notes/`
- Writer uses a per-file async mutex — concurrent tool calls on the same file serialize
- No git operations (user controls commits)
- Every write logs `{timestamp, tool, id, file, diff}` to `~/.local/state/mudrovacky/audit.log` for post-hoc inspection

---

## 9. Configuration

**Environment variables (all optional unless noted):**

| Variable | Default | Purpose |
|---|---|---|
| `MUDROVACKY_NOTES_DIR` | `~/git/michalzan/notes` | Source notes root. Required if default doesn't exist. |
| `MUDROVACKY_PORT` | `4321` | Web server port. |
| `ANTHROPIC_API_KEY` | — | Reserved for future AI features (summarization, smart discovery). Not used in v1. |

No config files. Env vars only.

---

## 10. Commands

Documented in `README.md` and as `package.json` scripts.

| Command | Effect |
|---|---|
| `npm install` | install all workspaces |
| `npm run dev` | tsx watch-mode for web server (auto-reload) |
| `npm run build` | `tsc --build` all packages |
| `npm start` | production: run compiled web server |
| `npm run mcp` | run compiled MCP server (primarily for `mcp inspector` debugging) |
| `npm test` | vitest across all packages |
| `npm run typecheck` | `tsc --noEmit` across all packages |

---

## 11. Testing

**Framework:** vitest.

**Key suites:**

- `core/test/discovery.test.ts` — fixture using `memfs` mirroring the real `notes/` layout, asserts exactly 16 projects with correct ids. Plus targeted cases: empty domain, project with all subdirs blacklisted, `.mudrovackyignore` respected.
- `core/test/parser.test.ts` — fixtures per signal:
  - `Status:` line in various positions
  - CLAUDE.md table fallback
  - Checkbox counting across multiple files
  - Next action priority order
  - Build-log date extraction (both `##` and `###`)
  - Issues table with various header spellings
- `core/test/writer.test.ts` — every writer function: idempotency where relevant, atomicity (simulate crash mid-write → original intact), per-file mutex serialization.
- `mcp/test/server.test.ts` — smoke test each tool via `@modelcontextprotocol/sdk` in-memory transport. Verify argument validation errors are surfaced.

No UI tests in v1 — dashboard is simple enough and the data layer is covered.

---

## 12. Edge cases

1. **`notes/` missing or empty** — web shows a "Set MUDROVACKY_NOTES_DIR" placeholder; MCP tools return `NotConfigured` error.
2. **Project directory deleted while running** — chokidar `unlinkDir` → SSE `project-removed` → card animates out of UI.
3. **New project created** — chokidar → discovery re-runs for affected subtree → SSE `project-added`.
4. **`build-log.md` missing on `append_build_log_entry`** — tool creates it with `# Build Log` heading then appends.
5. **Issues table missing on `add_issue`** — tool inserts the table under a `## Issues` heading at file end.
6. **Large burst of changes (`git pull`)** — chokidar `awaitWriteFinish` + 200 ms batch window → single coalesced re-parse.
7. **Concurrent writes to same file** — per-file mutex in writer; later callers await.
8. **Corrupted / non-UTF-8 markdown** — parser catches, returns `undefined` for all signals, logs to stderr; file still listed.
9. **Very long next-action string** — UI truncates at ~60 chars with ellipsis; full text available via tooltip.
10. **Project name collision across domains** — `id` includes full path, so unambiguous internally. UI shows unambiguous breadcrumb under the card title when needed.

---

## 13. Out of scope (v1)

- Git operations (commit, push, pull)
- Per-project detail pages
- Editing via the web UI
- Multi-user / authentication
- Mobile-responsive layout
- Database persistence (markdown is the only truth)
- Launchd / auto-start on boot (user runs `npm start` manually)
- Push notifications
- Search across project files

These are deliberate omissions. They may become v2 candidates if usage demands.

---

## 14. Open questions (to resolve in implementation plan)

- Exact mechanism for "click card to open in editor" — `open -a 'Visual Studio Code'`, `code` CLI, or OS-default for folders? (Decision in impl plan.)
- Color palette for phase buckets in both dark and light themes — concrete hex values picked during implementation.
- Precise regex / parser for CLAUDE.md status-table fallback — depends on how stable user keeps that table formatting.

---
