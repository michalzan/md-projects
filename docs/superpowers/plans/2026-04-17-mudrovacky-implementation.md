# Mudrovacky Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a local always-on dashboard + MCP server that tracks personal hobby project progress from markdown notes in `~/git/michalzan/notes/`.

**Architecture:** Two TypeScript Node processes (web + MCP) sharing a `core` library. Markdown is the single source of truth; writes through MCP edit markdown; dashboard live-updates via SSE driven by chokidar fs-watcher.

**Tech Stack:** TypeScript (ES modules, Node ≥20), Hono (HTTP), chokidar (fs-watch), `@modelcontextprotocol/sdk` (stdio MCP), vitest (testing).

**Spec:** `docs/superpowers/specs/2026-04-16-mudrovacky-design.md`

---

## File Structure

```
mudrovacky/
├── package.json                   # npm workspaces root, meta-scripts
├── tsconfig.base.json             # shared TS config (ES2022, NodeNext, strict)
├── .gitignore
├── README.md                      # install + commands + env vars
├── docs/                          # (already exists) specs + plans
├── packages/
│   ├── core/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── index.ts           # re-exports public surface
│   │   │   ├── types.ts           # Project, ProjectStatus, SSEMessage, etc.
│   │   │   ├── discovery.ts       # walk fs → Project[] (heuristic + blacklist + .mudrovackyignore)
│   │   │   ├── parser.ts          # extract ProjectStatus signals from MD files
│   │   │   ├── writer.ts          # atomic edits, per-file mutex, audit log, helper funcs
│   │   │   └── blacklist.ts       # blacklisted dir names constant
│   │   └── test/
│   │       ├── fixtures.ts        # helper to build tmp-dir notes trees
│   │       ├── discovery.test.ts
│   │       ├── parser.test.ts
│   │       └── writer.test.ts
│   ├── web/
│   │   ├── package.json
│   │   ├── tsconfig.json
│   │   ├── src/
│   │   │   ├── server.ts          # Hono app bootstrap + port listen
│   │   │   ├── routes.ts          # GET /, /api/projects, /api/sse, /static/*
│   │   │   ├── watcher.ts         # chokidar → re-parse → broadcast SSE
│   │   │   └── sse.ts             # SSE hub (subscriber set + broadcast)
│   │   └── public/
│   │       ├── index.html
│   │       ├── app.ts             # compiled to static/app.js
│   │       └── theme.css
│   └── mcp/
│       ├── package.json
│       ├── tsconfig.json
│       ├── src/
│       │   └── server.ts          # stdio MCP server + tool handlers
│       └── test/
│           └── server.test.ts     # in-memory transport smoke tests
```

Each file has one responsibility. `core` is pure (no IO frameworks, only `node:fs`/`node:path`). `web` and `mcp` both import `core`.

---

## Phase 1 — Workspace Scaffolding

### Task 1: Initialize git repo and root package

**Files:**
- Create: `.gitignore`
- Create: `package.json`
- Create: `tsconfig.base.json`
- Create: `README.md`

- [ ] **Step 1: Initialize git**

```bash
cd /Users/mike/git/michalzan/mudrovacky
git init -b main
```

- [ ] **Step 2: Write `.gitignore`**

```
node_modules/
dist/
.DS_Store
*.log
.superpowers/
coverage/
*.tsbuildinfo
.env
.env.*
```

- [ ] **Step 3: Write `package.json`**

Root scripts fan out to workspaces via `--workspaces --if-present`. No root aggregator `tsconfig.json` needed — each package owns its `build`/`typecheck`/`test`.

```json
{
  "name": "mudrovacky",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "engines": { "node": ">=20" },
  "workspaces": ["packages/*"],
  "scripts": {
    "build": "npm run build --workspaces --if-present",
    "typecheck": "npm run typecheck --workspaces --if-present",
    "test": "npm test --workspaces --if-present",
    "dev": "npm run dev -w @mudrovacky/web",
    "start": "npm run start -w @mudrovacky/web",
    "mcp": "npm run start -w @mudrovacky/mcp"
  },
  "devDependencies": {
    "@types/node": "^20.0.0",
    "tsx": "^4.19.0",
    "typescript": "^5.6.0",
    "vitest": "^2.0.0"
  }
}
```

- [ ] **Step 4: Write `tsconfig.base.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "NodeNext",
    "moduleResolution": "NodeNext",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "esModuleInterop": true,
    "skipLibCheck": true,
    "resolveJsonModule": true,
    "declaration": true,
    "declarationMap": true,
    "sourceMap": true,
    "composite": true,
    "incremental": true
  }
}
```

- [ ] **Step 5: Write `README.md`**

```markdown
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
```

- [ ] **Step 6: Install and commit**

```bash
npm install
git add .
git commit -m "chore: scaffold workspace root"
```

---

### Task 2: Scaffold `core` package

**Files:**
- Create: `packages/core/package.json`
- Create: `packages/core/tsconfig.json`
- Create: `packages/core/src/index.ts`
- Create: `packages/core/test/smoke.test.ts`

- [ ] **Step 1: Write `packages/core/package.json`**

```json
{
  "name": "@mudrovacky/core",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "dist/index.js",
  "types": "dist/index.d.ts",
  "exports": { ".": "./dist/index.js" },
  "scripts": {
    "build": "tsc -b",
    "test": "vitest run"
  }
}
```

- [ ] **Step 2: Write `packages/core/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src/**/*"]
}
```

- [ ] **Step 3: Write `packages/core/src/index.ts`**

```typescript
export const CORE_VERSION = "0.1.0";
```

- [ ] **Step 4: Write smoke test `packages/core/test/smoke.test.ts`**

```typescript
import { describe, it, expect } from "vitest";
import { CORE_VERSION } from "../src/index.js";

describe("core package", () => {
  it("exports a version string", () => {
    expect(CORE_VERSION).toBe("0.1.0");
  });
});
```

- [ ] **Step 5: Run test, expect PASS**

```bash
npm test -w @mudrovacky/core
```
Expected: `1 passed`.

- [ ] **Step 6: Commit**

```bash
git add packages/core
git commit -m "chore(core): scaffold package"
```

---

### Task 3: Scaffold `web` package

**Files:**
- Create: `packages/web/package.json`
- Create: `packages/web/tsconfig.json`
- Create: `packages/web/src/server.ts`

- [ ] **Step 1: Write `packages/web/package.json`**

```json
{
  "name": "@mudrovacky/web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "dist/server.js",
  "scripts": {
    "build": "tsc -b",
    "dev": "tsx watch src/server.ts",
    "start": "node dist/server.js"
  },
  "dependencies": {
    "@hono/node-server": "^1.13.0",
    "@mudrovacky/core": "*",
    "chokidar": "^4.0.0",
    "hono": "^4.6.0"
  }
}
```

- [ ] **Step 2: Write `packages/web/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src/**/*"],
  "references": [{ "path": "../core" }]
}
```

- [ ] **Step 3: Write placeholder `packages/web/src/server.ts`**

```typescript
import { CORE_VERSION } from "@mudrovacky/core";

console.log(`mudrovacky/web bootstrap — core ${CORE_VERSION}`);
```

- [ ] **Step 4: Install deps**

```bash
npm install
```

- [ ] **Step 5: Build and sanity-check**

```bash
npm run build
node packages/web/dist/server.js
```
Expected: prints `mudrovacky/web bootstrap — core 0.1.0`.

- [ ] **Step 6: Commit**

```bash
git add packages/web package-lock.json
git commit -m "chore(web): scaffold package"
```

---

### Task 4: Scaffold `mcp` package

**Files:**
- Create: `packages/mcp/package.json`
- Create: `packages/mcp/tsconfig.json`
- Create: `packages/mcp/src/server.ts`

- [ ] **Step 1: Write `packages/mcp/package.json`**

```json
{
  "name": "@mudrovacky/mcp",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "dist/server.js",
  "bin": { "mudrovacky-mcp": "dist/server.js" },
  "scripts": {
    "build": "tsc -b",
    "start": "node dist/server.js",
    "test": "vitest run"
  },
  "dependencies": {
    "@modelcontextprotocol/sdk": "^1.0.0",
    "@mudrovacky/core": "*"
  }
}
```

- [ ] **Step 2: Write `packages/mcp/tsconfig.json`**

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "src"
  },
  "include": ["src/**/*"],
  "references": [{ "path": "../core" }]
}
```

- [ ] **Step 3: Write placeholder `packages/mcp/src/server.ts`**

```typescript
import { CORE_VERSION } from "@mudrovacky/core";

console.error(`mudrovacky/mcp bootstrap — core ${CORE_VERSION}`);
```

- [ ] **Step 4: Install, build, verify**

```bash
npm install
npm run build
node packages/mcp/dist/server.js
```
Expected: stderr shows bootstrap line.

- [ ] **Step 5: Commit**

```bash
git add packages/mcp package-lock.json
git commit -m "chore(mcp): scaffold package"
```

---

## Phase 2 — Core: types, discovery

### Task 5: Define core types

**Files:**
- Create: `packages/core/src/types.ts`
- Modify: `packages/core/src/index.ts`

- [ ] **Step 1: Write `packages/core/src/types.ts`**

```typescript
export type Project = {
  id: string;
  name: string;
  domain: string;
  subdomain?: string;
  path: string;
  files: string[];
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

export type SSEMessage =
  | { type: "project-updated"; project: Project }
  | { type: "project-added"; project: Project }
  | { type: "project-removed"; id: string }
  | { type: "ping" };
```

- [ ] **Step 2: Update `packages/core/src/index.ts`**

```typescript
export * from "./types.js";
export const CORE_VERSION = "0.1.0";
```

- [ ] **Step 3: Build + typecheck**

```bash
npm run typecheck
```
Expected: no errors.

- [ ] **Step 4: Commit**

```bash
git add packages/core
git commit -m "feat(core): add Project / ProjectStatus / SSEMessage types"
```

---

### Task 6: Blacklist constant + test fixture helper

**Files:**
- Create: `packages/core/src/blacklist.ts`
- Create: `packages/core/test/fixtures.ts`

- [ ] **Step 1: Write `packages/core/src/blacklist.ts`**

```typescript
export const BLACKLISTED_DIR_NAMES = new Set<string>([
  "docs",
  "assets",
  "resources",
  "references",
  "sources",
  "plan",
  "session-notes",
  "build-log",
  "kicad",
  ".venv",
  "drafts",
  "output",
  "tex",
  "analysis",
  "analytics",
  "computation",
  "images",
  ".git",
  "node_modules",
]);

export function isBlacklisted(dirName: string): boolean {
  return BLACKLISTED_DIR_NAMES.has(dirName);
}
```

- [ ] **Step 2: Write fixture helper `packages/core/test/fixtures.ts`**

```typescript
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";

/** A spec like `{ "bikes/README.md": "# Bikes", "bikes/vulcan/tech-spec.md": "..." }`. */
export type TreeSpec = Record<string, string>;

export function makeTmpNotes(spec: TreeSpec): { root: string; cleanup: () => void } {
  const root = mkdtempSync(join(tmpdir(), "mudrovacky-test-"));
  for (const [relPath, content] of Object.entries(spec)) {
    const abs = join(root, relPath);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, content, "utf8");
  }
  return { root, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}
```

- [ ] **Step 3: Commit**

```bash
git add packages/core
git commit -m "feat(core): add dir blacklist + test fixture helper"
```

---

### Task 7: Discovery — single flat project (TDD)

**Files:**
- Create: `packages/core/test/discovery.test.ts`
- Create: `packages/core/src/discovery.ts`
- Modify: `packages/core/src/index.ts`

- [ ] **Step 1: Write failing test**

```typescript
// packages/core/test/discovery.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { discoverProjects } from "../src/discovery.js";
import { makeTmpNotes } from "./fixtures.js";

let cleanupFns: Array<() => void> = [];
afterEach(() => { cleanupFns.forEach(fn => fn()); cleanupFns = []; });

describe("discoverProjects — flat project", () => {
  it("finds a single project directly under a domain", () => {
    const { root, cleanup } = makeTmpNotes({
      "bikes/vulcan/tech-spec.md": "# Tech spec",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root);

    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({
      id: "bikes/vulcan",
      name: "vulcan",
      domain: "bikes",
      subdomain: undefined,
    });
    expect(projects[0]!.files).toEqual(["tech-spec.md"]);
  });
});
```

- [ ] **Step 2: Run test, expect FAIL**

```bash
npm test -w @mudrovacky/core
```
Expected: fail — module not found.

- [ ] **Step 3: Implement `packages/core/src/discovery.ts`**

```typescript
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import type { Project } from "./types.js";
import { isBlacklisted } from "./blacklist.js";

type DirEntry = { name: string; isDir: boolean };

function listDir(path: string): DirEntry[] {
  return readdirSync(path, { withFileTypes: true })
    .filter(e => !e.name.startsWith(".") || e.name === ".mudrovackyignore")
    .map(e => ({ name: e.name, isDir: e.isDirectory() }));
}

function mdFilesIn(path: string): string[] {
  return listDir(path).filter(e => !e.isDir && e.name.endsWith(".md")).map(e => e.name);
}

function nonBlacklistSubdirsWithMd(path: string): string[] {
  const out: string[] = [];
  for (const e of listDir(path)) {
    if (!e.isDir || isBlacklisted(e.name)) continue;
    if (dirHasMdRecursive(join(path, e.name))) out.push(e.name);
  }
  return out;
}

function dirHasMdRecursive(path: string): boolean {
  const entries = listDir(path);
  if (entries.some(e => !e.isDir && e.name.endsWith(".md"))) return true;
  for (const e of entries) {
    if (e.isDir && dirHasMdRecursive(join(path, e.name))) return true;
  }
  return false;
}

function makeProject(root: string, projectPath: string, domain: string, subdomain?: string): Project {
  const rel = relative(root, projectPath);
  const name = rel.split("/").pop()!;
  return {
    id: rel,
    name,
    domain,
    subdomain,
    path: projectPath,
    files: mdFilesIn(projectPath),
    status: { lastActivity: statSync(projectPath).mtime },
  };
}

function walk(root: string, path: string, domain: string, subdomain: string | undefined, out: Project[]): void {
  const subProjectDirs = nonBlacklistSubdirsWithMd(path);
  if (subProjectDirs.length === 0) {
    // leaf project
    if (dirHasMdRecursive(path)) out.push(makeProject(root, path, domain, subdomain));
    return;
  }
  // container — recurse
  for (const sub of subProjectDirs) {
    const childPath = join(path, sub);
    const childSubdomain = subdomain ?? (path === join(root, domain) ? undefined : relative(join(root, domain), path));
    // Going one level deeper: if we're inside a subdomain, that subdomain stays; else this `sub` could start a subdomain if it itself is a container
    const subSubdomains = nonBlacklistSubdirsWithMd(childPath);
    if (subSubdomains.length === 0) {
      out.push(makeProject(root, childPath, domain, childSubdomain));
    } else {
      // `sub` acts as subdomain (or deeper)
      const nextSubdomain = childSubdomain ? `${childSubdomain}/${sub}` : sub;
      for (const leaf of subSubdomains) {
        walk(root, join(childPath, leaf), domain, nextSubdomain, out);
      }
    }
  }
}

export function discoverProjects(root: string): Project[] {
  const out: Project[] = [];
  for (const entry of listDir(root)) {
    if (!entry.isDir || isBlacklisted(entry.name)) continue;
    const domainPath = join(root, entry.name);
    const subs = nonBlacklistSubdirsWithMd(domainPath);
    if (subs.length === 0) {
      // domain-as-project (e.g. heat-pump)
      if (dirHasMdRecursive(domainPath)) {
        out.push({
          ...makeProject(root, domainPath, entry.name),
          id: `${entry.name}/${entry.name}`,
        });
      }
    } else {
      walk(root, domainPath, entry.name, undefined, out);
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
```

- [ ] **Step 4: Export from index**

Modify `packages/core/src/index.ts`:

```typescript
export * from "./types.js";
export { discoverProjects } from "./discovery.js";
export { BLACKLISTED_DIR_NAMES, isBlacklisted } from "./blacklist.js";
export const CORE_VERSION = "0.1.0";
```

- [ ] **Step 5: Run test, expect PASS**

```bash
npm test -w @mudrovacky/core
```

- [ ] **Step 6: Commit**

```bash
git add packages/core
git commit -m "feat(core): discover flat project under domain"
```

---

### Task 8: Discovery — domain-as-project

**Files:**
- Modify: `packages/core/test/discovery.test.ts`

- [ ] **Step 1: Append test**

```typescript
describe("discoverProjects — domain-as-project", () => {
  it("treats a domain with only .md at top-level as its own project", () => {
    const { root, cleanup } = makeTmpNotes({
      "heat-pump/setup.md": "# Setup",
      "heat-pump/resources/README.md": "# resources",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root);

    expect(projects).toHaveLength(1);
    expect(projects[0]!.id).toBe("heat-pump/heat-pump");
    expect(projects[0]!.domain).toBe("heat-pump");
    expect(projects[0]!.name).toBe("heat-pump");
    expect(projects[0]!.files).toContain("setup.md");
  });
});
```

- [ ] **Step 2: Run test, expect PASS**

```bash
npm test -w @mudrovacky/core
```

- [ ] **Step 3: Commit**

```bash
git add packages/core
git commit -m "test(core): domain-as-project case"
```

---

### Task 9: Discovery — sub-domain recursion

**Files:**
- Modify: `packages/core/test/discovery.test.ts`

- [ ] **Step 1: Append test**

```typescript
describe("discoverProjects — sub-domain", () => {
  it("recurses through sub-domain when intermediate dir has sibling projects", () => {
    const { root, cleanup } = makeTmpNotes({
      "physics/qs/boundary/drafts/thesis.md": "# Thesis",
      "physics/qs/resolution/paper.md": "# Paper",
      "physics/qs/README.md": "# qs shared",
      "physics/qs/thermal/plan.md": "# Plan",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root).map(p => p.id).sort();

    expect(projects).toEqual([
      "physics/qs/boundary",
      "physics/qs/resolution",
      "physics/qs/thermal",
    ]);
  });

  it("records subdomain on projects nested under a sub-domain", () => {
    const { root, cleanup } = makeTmpNotes({
      "guitar/pedals/fuzz/design.md": "# fuzz",
      "guitar/pedals/violin/design.md": "# violin",
      "guitar/pedals/branding.md": "# shared",
    });
    cleanupFns.push(cleanup);

    const projects = discoverProjects(root);
    for (const p of projects) {
      expect(p.domain).toBe("guitar");
      expect(p.subdomain).toBe("pedals");
    }
  });
});
```

- [ ] **Step 2: Run tests, expect PASS**

```bash
npm test -w @mudrovacky/core
```
If something fails, fix `discovery.ts` incrementally until all cases pass. The first test depends on `drafts/` being blacklisted (it is) and `README.md` at qs level being shared (not triggering a project at qs).

- [ ] **Step 3: Commit**

```bash
git add packages/core
git commit -m "test(core): sub-domain nesting + subdomain attribution"
```

---

### Task 10: Discovery — `.mudrovackyignore` support

**Files:**
- Modify: `packages/core/src/discovery.ts`
- Modify: `packages/core/test/discovery.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("discoverProjects — .mudrovackyignore", () => {
  it("excludes paths matching ignore globs", () => {
    const { root, cleanup } = makeTmpNotes({
      ".mudrovackyignore": "wargaming/**\n",
      "bikes/vulcan/tech-spec.md": "#",
      "wargaming/trench/army.md": "#",
      "wargaming/wh40k/list.md": "#",
    });
    cleanupFns.push(cleanup);

    const ids = discoverProjects(root).map(p => p.id);
    expect(ids).toEqual(["bikes/vulcan"]);
  });
});
```

- [ ] **Step 2: Run test, expect FAIL (wargaming still discovered)**

```bash
npm test -w @mudrovacky/core
```

- [ ] **Step 3: Implement ignore support in `discovery.ts`**

Add at top (imports):

```typescript
import { readFileSync, existsSync } from "node:fs";
```

Add helper:

```typescript
function loadIgnore(root: string): (relPath: string) => boolean {
  const path = join(root, ".mudrovackyignore");
  if (!existsSync(path)) return () => false;
  const patterns = readFileSync(path, "utf8")
    .split("\n")
    .map(l => l.trim())
    .filter(l => l && !l.startsWith("#"));
  const regexes = patterns.map(globToRegex);
  return (relPath: string) => regexes.some(re => re.test(relPath));
}

function globToRegex(glob: string): RegExp {
  // Supports: * (no slash), ** (any path), ? (single char). Anchored at start.
  const re = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "§§")
    .replace(/\*/g, "[^/]*")
    .replace(/§§/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${re}$`);
}
```

Modify `discoverProjects` and `walk`/`makeProject` flow so the `relative(root, dir)` path is checked against `ignore` before emitting a project or recursing:

```typescript
export function discoverProjects(root: string): Project[] {
  const ignore = loadIgnore(root);
  const out: Project[] = [];
  for (const entry of listDir(root)) {
    if (!entry.isDir || isBlacklisted(entry.name)) continue;
    if (ignore(entry.name)) continue;
    const domainPath = join(root, entry.name);
    const subs = nonBlacklistSubdirsWithMd(domainPath).filter(s => !ignore(`${entry.name}/${s}`));
    if (subs.length === 0) {
      if (dirHasMdRecursive(domainPath) && !ignore(`${entry.name}/**`)) {
        const p = makeProject(root, domainPath, entry.name);
        out.push({ ...p, id: `${entry.name}/${entry.name}` });
      }
    } else {
      walk(root, domainPath, entry.name, undefined, out, ignore);
    }
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}
```

Thread `ignore` through `walk`, skipping any `sub` whose `relative(root, path)` matches.

- [ ] **Step 4: Run tests, expect PASS**

```bash
npm test -w @mudrovacky/core
```

- [ ] **Step 5: Commit**

```bash
git add packages/core
git commit -m "feat(core): respect .mudrovackyignore globs"
```

---

### Task 11: Discovery — end-to-end against real `notes/` structure

**Files:**
- Modify: `packages/core/test/discovery.test.ts`

- [ ] **Step 1: Add integration test using a large fixture**

```typescript
describe("discoverProjects — end-to-end real-ish structure", () => {
  it("produces the 16 projects matching the spec", () => {
    const { root, cleanup } = makeTmpNotes({
      "assistant/PERSONA.md": "#", "assistant/PROJECT.md": "#",
      "assistant/plan/DAY_ZERO.md": "#",
      "bikes/README.md": "#", "bikes/docs/brand.md": "#",
      "bikes/vulcan-bobber-project/tech-spec.md": "#",
      "digital-content/recommendation-engine/plan.md": "#",
      "gamedev/power-cycle/01_CONCEPT.md": "#",
      "guitar/marshall-rebuild/build-log.md": "#",
      "guitar/pedals/branding.md": "#",
      "guitar/pedals/dirty-violin-pedal/design.md": "#",
      "guitar/pedals/fuzz-pedal/design.md": "#",
      "guitar/pedals/white-voicing-pedal/design.md": "#",
      "heat-pump/setup.md": "#", "heat-pump/resources/README.md": "#",
      "physics/quantum-synthesis/README.md": "#",
      "physics/quantum-synthesis/boundary-of-time/drafts/thesis.md": "#",
      "physics/quantum-synthesis/resolution-theorem/paper.md": "#",
      "physics/quantum-synthesis/spectral-edge-anomaly/results.md": "#",
      "physics/quantum-synthesis/thermal-time/plan.md": "#",
      "talks/plan.md": "#",
      "wargaming/trench-crusade/army.md": "#",
      "wargaming/wh40k/list.md": "#",
    });
    cleanupFns.push(cleanup);

    const ids = discoverProjects(root).map(p => p.id).sort();

    expect(ids).toEqual([
      "assistant/assistant",
      "bikes/vulcan-bobber-project",
      "digital-content/recommendation-engine",
      "gamedev/power-cycle",
      "guitar/marshall-rebuild",
      "guitar/pedals/dirty-violin-pedal",
      "guitar/pedals/fuzz-pedal",
      "guitar/pedals/white-voicing-pedal",
      "heat-pump/heat-pump",
      "physics/quantum-synthesis/boundary-of-time",
      "physics/quantum-synthesis/resolution-theorem",
      "physics/quantum-synthesis/spectral-edge-anomaly",
      "physics/quantum-synthesis/thermal-time",
      "talks/talks",
      "wargaming/trench-crusade",
      "wargaming/wh40k",
    ]);
  });
});
```

- [ ] **Step 2: Run, expect PASS**

If it fails, read the diff between expected and actual, fix `discovery.ts` — most likely a subdomain attribution or `talks/talks` (domain-as-project where the domain has only top-level `.md`) case.

- [ ] **Step 3: Commit**

```bash
git add packages/core
git commit -m "test(core): e2e discovery matches spec's 16-project layout"
```

---

## Phase 3 — Core: parser

### Task 12: Parser — `lastActivity` from mtime

**Files:**
- Create: `packages/core/src/parser.ts`
- Create: `packages/core/test/parser.test.ts`
- Modify: `packages/core/src/index.ts`

- [ ] **Step 1: Write failing test**

```typescript
// packages/core/test/parser.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { utimesSync } from "node:fs";
import { join } from "node:path";
import { makeTmpNotes } from "./fixtures.js";
import { parseProjectStatus } from "../src/parser.js";

let cleanupFns: Array<() => void> = [];
afterEach(() => { cleanupFns.forEach(fn => fn()); cleanupFns = []; });

describe("parser — lastActivity", () => {
  it("returns newest mtime across md files", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/a.md": "old",
      "p/b.md": "new",
    });
    cleanupFns.push(cleanup);

    const past = new Date("2020-01-01T00:00:00Z");
    utimesSync(join(root, "p/a.md"), past, past);
    const newer = new Date("2025-06-01T12:00:00Z");
    utimesSync(join(root, "p/b.md"), newer, newer);

    const status = parseProjectStatus(join(root, "p"), ["a.md", "b.md"]);
    expect(status.lastActivity.toISOString()).toBe(newer.toISOString());
  });
});
```

- [ ] **Step 2: Run, expect FAIL (module missing)**

- [ ] **Step 3: Implement `packages/core/src/parser.ts`**

```typescript
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ProjectStatus } from "./types.js";

export function parseProjectStatus(projectPath: string, files: string[]): ProjectStatus {
  const lastActivity = files.length === 0
    ? statSync(projectPath).mtime
    : files
        .map(f => statSync(join(projectPath, f)).mtime)
        .sort((a, b) => b.getTime() - a.getTime())[0]!;
  return { lastActivity };
}

function readMd(projectPath: string, file: string): string {
  return readFileSync(join(projectPath, file), "utf8");
}
```

- [ ] **Step 4: Export from `index.ts`**

```typescript
export { parseProjectStatus } from "./parser.js";
```

- [ ] **Step 5: Run test, expect PASS**

- [ ] **Step 6: Commit**

```bash
git commit -am "feat(core): parse lastActivity from mtime"
```

---

### Task 13: Parser — `phase` from `Status:` line

**Files:**
- Modify: `packages/core/src/parser.ts`
- Modify: `packages/core/test/parser.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("parser — phase", () => {
  it("extracts phase from 'Status: ...' line in README.md", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/README.md": "# Proj\n\nSome text.\n\nStatus: Build phase.\n",
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["README.md"]);
    expect(s.phase).toBe("Build phase");
  });

  it("searches tech-spec.md if no README.md", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/tech-spec.md": "Status: Research phase",
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["tech-spec.md"]);
    expect(s.phase).toBe("Research phase");
  });

  it("is undefined when no Status line exists", () => {
    const { root, cleanup } = makeTmpNotes({ "p/notes.md": "# nothing" });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["notes.md"]);
    expect(s.phase).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement in `parser.ts`**

Replace the exported function:

```typescript
export function parseProjectStatus(projectPath: string, files: string[]): ProjectStatus {
  const lastActivity = files.length === 0
    ? statSync(projectPath).mtime
    : files
        .map(f => statSync(join(projectPath, f)).mtime)
        .sort((a, b) => b.getTime() - a.getTime())[0]!;
  const phase = extractPhase(projectPath, files);
  return { lastActivity, phase };
}

const PHASE_FILE_PRIORITY = ["README.md", "tech-spec.md", "design-brief.md"];

function extractPhase(projectPath: string, files: string[]): string | undefined {
  const candidates = PHASE_FILE_PRIORITY.filter(f => files.includes(f));
  for (const cand of candidates) {
    const match = readMd(projectPath, cand).match(/^Status:\s*(.+?)\.?\s*$/m);
    if (match) return match[1]!.trim();
  }
  // fallback: any file
  for (const f of files) {
    const match = readMd(projectPath, f).match(/^Status:\s*(.+?)\.?\s*$/m);
    if (match) return match[1]!.trim();
  }
  return undefined;
}
```

- [ ] **Step 4: Run tests, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): parse phase from Status: line"
```

---

### Task 14: Parser — checkboxes across all files

**Files:**
- Modify: `packages/core/src/parser.ts`
- Modify: `packages/core/test/parser.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("parser — checkboxes", () => {
  it("counts done vs total across all md files", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/a.md": "- [x] one\n- [ ] two\n- [ ] three",
      "p/b.md": "- [x] four",
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["a.md", "b.md"]);
    expect(s.checkboxes).toEqual({ done: 2, total: 4 });
  });

  it("returns undefined when no checkboxes exist", () => {
    const { root, cleanup } = makeTmpNotes({ "p/a.md": "no boxes" });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["a.md"]);
    expect(s.checkboxes).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `parser.ts`:

```typescript
function extractCheckboxes(projectPath: string, files: string[]): { done: number; total: number } | undefined {
  let done = 0, total = 0;
  for (const f of files) {
    const body = readMd(projectPath, f);
    for (const m of body.matchAll(/^\s*[-*]\s+\[([ xX])\]/gm)) {
      total++;
      if (m[1] === "x" || m[1] === "X") done++;
    }
  }
  return total === 0 ? undefined : { done, total };
}
```

Extend `parseProjectStatus`:

```typescript
return { lastActivity, phase, checkboxes: extractCheckboxes(projectPath, files) };
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): checkbox progress counting"
```

---

### Task 15: Parser — `nextAction`

**Files:**
- Modify: `packages/core/src/parser.ts`
- Modify: `packages/core/test/parser.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("parser — nextAction", () => {
  it("returns first unchecked box from build-log.md first", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/build-log.md": "- [x] done\n- [ ] test the bias\n- [ ] later",
      "p/README.md": "- [ ] something else",
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["build-log.md", "README.md"]);
    expect(s.nextAction).toBe("test the bias");
  });

  it("falls back to 'Next steps' heading when no checkboxes", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/README.md": "# P\n\n## Next steps\n\n- order capacitors\n- solder\n",
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["README.md"]);
    expect(s.nextAction).toBe("order capacitors");
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `parser.ts`:

```typescript
const NEXT_ACTION_FILE_PRIORITY = ["build-log.md", "README.md"];
const NEXT_SECTION_HEADINGS = /^#{1,6}\s+(Next steps|Next|TODO|Plan)\s*$/im;

function extractNextAction(projectPath: string, files: string[]): string | undefined {
  const ordered = [
    ...NEXT_ACTION_FILE_PRIORITY.filter(f => files.includes(f)),
    ...files.filter(f => !NEXT_ACTION_FILE_PRIORITY.includes(f)).sort(),
  ];
  // 1) first unchecked checkbox
  for (const f of ordered) {
    const m = readMd(projectPath, f).match(/^\s*[-*]\s+\[\s\]\s+(.+)$/m);
    if (m) return m[1]!.trim();
  }
  // 2) first bullet under a "Next" section
  for (const f of ordered) {
    const body = readMd(projectPath, f);
    const headIdx = body.search(NEXT_SECTION_HEADINGS);
    if (headIdx < 0) continue;
    const after = body.slice(headIdx);
    const bullet = after.match(/\n\s*[-*]\s+(.+)/);
    if (bullet) return bullet[1]!.trim();
  }
  return undefined;
}
```

Extend `parseProjectStatus`:

```typescript
return {
  lastActivity,
  phase,
  checkboxes: extractCheckboxes(projectPath, files),
  nextAction: extractNextAction(projectPath, files),
};
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): extract next action"
```

---

### Task 16: Parser — `recentBuildLog`

**Files:**
- Modify: `packages/core/src/parser.ts`
- Modify: `packages/core/test/parser.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("parser — recentBuildLog", () => {
  it("returns the latest dated entry body preview", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/build-log.md": [
        "# Build Log",
        "",
        "### 2025-01-10",
        "",
        "First work. Replaced caps.",
        "",
        "### 2025-03-22",
        "",
        "Second work. Measured 30mV output on V1.",
        "",
      ].join("\n"),
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["build-log.md"]);
    expect(s.recentBuildLog?.date).toBe("2025-03-22");
    expect(s.recentBuildLog?.preview.startsWith("Second work. Measured")).toBe(true);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `parser.ts`:

```typescript
function extractRecentBuildLog(projectPath: string, files: string[]): { date: string; preview: string } | undefined {
  if (!files.includes("build-log.md")) return undefined;
  const body = readMd(projectPath, "build-log.md");
  const headingRE = /^#{2,3}\s+(\d{4}-\d{2}-\d{2})\s*$/gm;
  let lastDate: string | undefined;
  let lastIdx = -1;
  for (const m of body.matchAll(headingRE)) {
    const d = m[1]!;
    if (!lastDate || d > lastDate) { lastDate = d; lastIdx = m.index! + m[0].length; }
  }
  if (!lastDate) return undefined;
  const afterRaw = body.slice(lastIdx).trim();
  const preview = afterRaw.split(/\r?\n\s*\n/)[0]!.replace(/\s+/g, " ").slice(0, 120);
  return { date: lastDate, preview };
}
```

Extend `parseProjectStatus`:

```typescript
return {
  lastActivity,
  phase,
  checkboxes: extractCheckboxes(projectPath, files),
  nextAction: extractNextAction(projectPath, files),
  recentBuildLog: extractRecentBuildLog(projectPath, files),
};
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): extract recent build-log entry"
```

---

### Task 17: Parser — `openIssues`

**Files:**
- Modify: `packages/core/src/parser.ts`
- Modify: `packages/core/test/parser.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("parser — openIssues", () => {
  it("counts rows where Solution cell is empty or -", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/build-log.md": [
        "## Issues",
        "",
        "| Date | Problem | Solution |",
        "|---|---|---|",
        "| 2025-01-01 | first | fixed it |",
        "| 2025-02-02 | second |   |",
        "| 2025-03-03 | third | - |",
        "| 2025-04-04 | fourth | resolved |",
        "",
      ].join("\n"),
    });
    cleanupFns.push(cleanup);
    const s = parseProjectStatus(join(root, "p"), ["build-log.md"]);
    expect(s.openIssues).toBe(2);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `parser.ts`:

```typescript
function extractOpenIssues(projectPath: string, files: string[]): number | undefined {
  let open = 0;
  let foundTable = false;
  for (const f of files) {
    const body = readMd(projectPath, f);
    const lines = body.split("\n");
    for (let i = 0; i < lines.length - 1; i++) {
      const header = lines[i]!;
      const sep = lines[i + 1]!;
      if (!/^\|/.test(header) || !/^\|[-:| ]+\|?\s*$/.test(sep)) continue;
      const cols = header.split("|").map(c => c.trim().toLowerCase()).filter(c => c !== "");
      const solIdx = cols.findIndex(c => c === "solution" || c === "resolution");
      if (solIdx < 0) continue;
      const problemLike = cols.some(c => c.includes("problem") || c.includes("issue"));
      if (!problemLike) continue;
      foundTable = true;
      for (let j = i + 2; j < lines.length; j++) {
        const row = lines[j]!;
        if (!/^\|/.test(row)) break;
        const cells = row.split("|").map(c => c.trim()).filter((_, idx, arr) => idx > 0 && idx < arr.length - 1);
        const sol = cells[solIdx] ?? "";
        if (sol === "" || sol === "-") open++;
      }
    }
  }
  return foundTable ? open : undefined;
}
```

Extend `parseProjectStatus`:

```typescript
return {
  lastActivity,
  phase,
  checkboxes: extractCheckboxes(projectPath, files),
  nextAction: extractNextAction(projectPath, files),
  recentBuildLog: extractRecentBuildLog(projectPath, files),
  openIssues: extractOpenIssues(projectPath, files),
};
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): count open issues in pipe tables"
```

---

### Task 18: Wire parser into discovery

**Files:**
- Modify: `packages/core/src/discovery.ts`
- Modify: `packages/core/test/discovery.test.ts`

- [ ] **Step 1: Add test**

```typescript
describe("discoverProjects — includes parsed status", () => {
  it("populates status fields on every discovered project", () => {
    const { root, cleanup } = makeTmpNotes({
      "p/README.md": "Status: Build phase\n\n- [x] a\n- [ ] b\n",
    });
    cleanupFns.push(cleanup);
    const [proj] = discoverProjects(root);
    expect(proj!.status.phase).toBe("Build phase");
    expect(proj!.status.checkboxes).toEqual({ done: 1, total: 2 });
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Modify `makeProject` in `discovery.ts`**

```typescript
import { parseProjectStatus } from "./parser.js";

function makeProject(root: string, projectPath: string, domain: string, subdomain?: string): Project {
  const rel = relative(root, projectPath);
  const name = rel.split("/").pop()!;
  const files = mdFilesIn(projectPath);
  return {
    id: rel,
    name,
    domain,
    subdomain,
    path: projectPath,
    files,
    status: parseProjectStatus(projectPath, files),
  };
}
```

- [ ] **Step 4: Run tests, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): discovery populates ProjectStatus via parser"
```

---

## Phase 4 — Core: writer

### Task 19: Writer — atomic write helper + per-file mutex

**Files:**
- Create: `packages/core/src/writer.ts`
- Create: `packages/core/test/writer.test.ts`
- Modify: `packages/core/src/index.ts`

- [ ] **Step 1: Write failing test**

```typescript
// packages/core/test/writer.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeTmpNotes } from "./fixtures.js";
import { atomicWriteFile, withFileLock } from "../src/writer.js";

let cleanupFns: Array<() => void> = [];
afterEach(() => { cleanupFns.forEach(fn => fn()); cleanupFns = []; });

describe("writer — atomicWriteFile", () => {
  it("writes content fully", async () => {
    const { root, cleanup } = makeTmpNotes({ "a.md": "old" });
    cleanupFns.push(cleanup);
    await atomicWriteFile(join(root, "a.md"), "new");
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("new");
  });
});

describe("writer — withFileLock", () => {
  it("serializes concurrent writes to the same file", async () => {
    const { root, cleanup } = makeTmpNotes({ "a.md": "" });
    cleanupFns.push(cleanup);
    const path = join(root, "a.md");
    const order: string[] = [];
    await Promise.all([
      withFileLock(path, async () => { order.push("A-start"); await new Promise(r => setTimeout(r, 20)); order.push("A-end"); }),
      withFileLock(path, async () => { order.push("B-start"); order.push("B-end"); }),
    ]);
    expect(order).toEqual(["A-start", "A-end", "B-start", "B-end"]);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement `packages/core/src/writer.ts`**

```typescript
import { writeFileSync, renameSync, readFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { randomBytes } from "node:crypto";

const locks = new Map<string, Promise<void>>();

export async function withFileLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(path) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(r => { release = r; });
  locks.set(path, prev.then(() => current));
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(path) === prev.then(() => current)) locks.delete(path);
  }
}

export async function atomicWriteFile(path: string, content: string): Promise<void> {
  mkdirSync(dirname(path), { recursive: true });
  const tmpPath = `${path}.${randomBytes(4).toString("hex")}.tmp`;
  writeFileSync(tmpPath, content, "utf8");
  renameSync(tmpPath, path);
}

export function readFileIfExists(path: string): string | undefined {
  return existsSync(path) ? readFileSync(path, "utf8") : undefined;
}
```

- [ ] **Step 4: Export from index**

```typescript
export * from "./writer.js";
```

- [ ] **Step 5: Run tests, expect PASS**

- [ ] **Step 6: Commit**

```bash
git commit -am "feat(core): atomic write + per-file mutex"
```

---

### Task 20: Writer — audit log

**Files:**
- Modify: `packages/core/src/writer.ts`
- Modify: `packages/core/test/writer.test.ts`

- [ ] **Step 1: Add test**

```typescript
import { homedir } from "node:os";
import { existsSync, readFileSync, rmSync } from "node:fs";

describe("writer — audit log", () => {
  it("appends one JSON line per audited write", async () => {
    const { auditLog, writeAudit } = await import("../src/writer.js");
    const tmpLog = join(tmpdir(), `mudro-audit-${Date.now()}.log`);
    (globalThis as any).__MUDROVACKY_AUDIT_PATH__ = tmpLog;
    writeAudit({ tool: "test_tool", id: "x/y", file: "a.md", diff: "+hello" });
    writeAudit({ tool: "test_tool", id: "x/y", file: "b.md", diff: "+world" });
    const lines = readFileSync(tmpLog, "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!)).toMatchObject({ tool: "test_tool", file: "a.md" });
    rmSync(tmpLog);
  });
});
```

Import `tmpdir` at top: `import { tmpdir } from "node:os";`.

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Extend `writer.ts`**

```typescript
export type AuditEntry = { tool: string; id: string; file: string; diff: string };

function auditPath(): string {
  const override = (globalThis as any).__MUDROVACKY_AUDIT_PATH__ as string | undefined;
  if (override) return override;
  const home = process.env.HOME ?? "/tmp";
  return join(home, ".local", "state", "mudrovacky", "audit.log");
}

export function writeAudit(entry: AuditEntry): void {
  const path = auditPath();
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + "\n");
}

export const auditLog = { write: writeAudit };
```

- [ ] **Step 4: Run tests, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): write audit log entries"
```

---

### Task 21: Writer — `appendBuildLogEntry`

**Files:**
- Modify: `packages/core/src/writer.ts`
- Modify: `packages/core/test/writer.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("writer — appendBuildLogEntry", () => {
  it("creates build-log.md with header when missing", async () => {
    const { root, cleanup } = makeTmpNotes({});
    cleanupFns.push(cleanup);
    const { appendBuildLogEntry } = await import("../src/writer.js");
    await appendBuildLogEntry({ projectPath: root, text: "hello", date: "2026-04-17" });
    const body = readFileSync(join(root, "build-log.md"), "utf8");
    expect(body).toContain("# Build Log");
    expect(body).toContain("### 2026-04-17");
    expect(body).toContain("hello");
  });

  it("appends to existing file preserving order", async () => {
    const { root, cleanup } = makeTmpNotes({
      "build-log.md": "# Build Log\n\n### 2025-01-01\n\nfirst\n",
    });
    cleanupFns.push(cleanup);
    const { appendBuildLogEntry } = await import("../src/writer.js");
    await appendBuildLogEntry({ projectPath: root, text: "second", date: "2025-02-02" });
    const body = readFileSync(join(root, "build-log.md"), "utf8");
    const firstIdx = body.indexOf("first");
    const secondIdx = body.indexOf("second");
    expect(firstIdx).toBeLessThan(secondIdx);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `writer.ts`:

```typescript
export type AppendBuildLogArgs = { projectPath: string; text: string; date?: string };

export async function appendBuildLogEntry(args: AppendBuildLogArgs): Promise<void> {
  const path = join(args.projectPath, "build-log.md");
  const date = args.date ?? new Date().toISOString().slice(0, 10);
  await withFileLock(path, async () => {
    const existing = readFileIfExists(path);
    const prefix = existing ?? "# Build Log\n";
    const body = prefix.trimEnd() + `\n\n### ${date}\n\n${args.text.trim()}\n`;
    await atomicWriteFile(path, body);
    writeAudit({ tool: "append_build_log_entry", id: "", file: "build-log.md", diff: `+### ${date}\n+${args.text}` });
  });
}
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): appendBuildLogEntry"
```

---

### Task 22: Writer — `toggleCheckbox`

**Files:**
- Modify: `packages/core/src/writer.ts`
- Modify: `packages/core/test/writer.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("writer — toggleCheckbox", () => {
  it("flips [ ] to [x]", async () => {
    const { root, cleanup } = makeTmpNotes({ "a.md": "- [ ] one\n- [ ] two\n" });
    cleanupFns.push(cleanup);
    const { toggleCheckbox } = await import("../src/writer.js");
    await toggleCheckbox({ filePath: join(root, "a.md"), line: 1 });
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("- [x] one\n- [ ] two\n");
  });

  it("rejects when line is not a checkbox", async () => {
    const { root, cleanup } = makeTmpNotes({ "a.md": "hello\n" });
    cleanupFns.push(cleanup);
    const { toggleCheckbox } = await import("../src/writer.js");
    await expect(toggleCheckbox({ filePath: join(root, "a.md"), line: 1 })).rejects.toThrow(/checkbox/i);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `writer.ts`:

```typescript
export type ToggleCheckboxArgs = { filePath: string; line: number };

export async function toggleCheckbox(args: ToggleCheckboxArgs): Promise<void> {
  await withFileLock(args.filePath, async () => {
    const body = readFileSync(args.filePath, "utf8");
    const lines = body.split("\n");
    const idx = args.line - 1;
    const target = lines[idx];
    if (target === undefined) throw new Error(`line ${args.line} out of range`);
    const m = target.match(/^(\s*[-*]\s+\[)([ xX])(\].*)$/);
    if (!m) throw new Error(`line ${args.line} is not a checkbox: ${JSON.stringify(target)}`);
    const nextChar = m[2] === " " ? "x" : " ";
    lines[idx] = `${m[1]}${nextChar}${m[3]}`;
    await atomicWriteFile(args.filePath, lines.join("\n"));
    writeAudit({ tool: "toggle_checkbox", id: "", file: args.filePath, diff: `~L${args.line}` });
  });
}
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): toggleCheckbox"
```

---

### Task 23: Writer — `setStatus`

**Files:**
- Modify: `packages/core/src/writer.ts`
- Modify: `packages/core/test/writer.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("writer — setStatus", () => {
  it("replaces existing Status: line", async () => {
    const { root, cleanup } = makeTmpNotes({ "README.md": "# P\n\nStatus: Old\n\nMore text\n" });
    cleanupFns.push(cleanup);
    const { setStatus } = await import("../src/writer.js");
    await setStatus({ filePath: join(root, "README.md"), phase: "Build phase" });
    const body = readFileSync(join(root, "README.md"), "utf8");
    expect(body).toContain("Status: Build phase");
    expect(body).not.toContain("Status: Old");
  });

  it("inserts Status: when missing, after first H1", async () => {
    const { root, cleanup } = makeTmpNotes({ "README.md": "# Title\n\nBody\n" });
    cleanupFns.push(cleanup);
    const { setStatus } = await import("../src/writer.js");
    await setStatus({ filePath: join(root, "README.md"), phase: "Concept" });
    const body = readFileSync(join(root, "README.md"), "utf8");
    expect(body).toMatch(/# Title\n\nStatus: Concept\n/);
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

```typescript
export type SetStatusArgs = { filePath: string; phase: string };

export async function setStatus(args: SetStatusArgs): Promise<void> {
  await withFileLock(args.filePath, async () => {
    const existing = readFileIfExists(args.filePath) ?? "";
    let next: string;
    if (/^Status:/m.test(existing)) {
      next = existing.replace(/^Status:.*$/m, `Status: ${args.phase}`);
    } else {
      const h1 = existing.match(/^(#\s+.+)$/m);
      if (h1) {
        next = existing.replace(h1[0], `${h1[0]}\n\nStatus: ${args.phase}`);
      } else {
        next = `Status: ${args.phase}\n\n${existing}`;
      }
    }
    await atomicWriteFile(args.filePath, next);
    writeAudit({ tool: "set_status", id: "", file: args.filePath, diff: `Status: ${args.phase}` });
  });
}
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): setStatus"
```

---

### Task 24: Writer — `addIssue`

**Files:**
- Modify: `packages/core/src/writer.ts`
- Modify: `packages/core/test/writer.test.ts`

- [ ] **Step 1: Add failing test**

```typescript
describe("writer — addIssue", () => {
  it("creates issues table when missing", async () => {
    const { root, cleanup } = makeTmpNotes({ "README.md": "# P\n" });
    cleanupFns.push(cleanup);
    const { addIssue } = await import("../src/writer.js");
    await addIssue({ filePath: join(root, "README.md"), problem: "gasket leaks", date: "2026-04-17" });
    const body = readFileSync(join(root, "README.md"), "utf8");
    expect(body).toContain("## Issues");
    expect(body).toContain("| Date | Problem | Solution |");
    expect(body).toContain("| 2026-04-17 | gasket leaks |  |");
  });

  it("appends row to existing table", async () => {
    const initial = "# P\n\n## Issues\n\n| Date | Problem | Solution |\n|---|---|---|\n| 2025-01-01 | x | fixed |\n";
    const { root, cleanup } = makeTmpNotes({ "README.md": initial });
    cleanupFns.push(cleanup);
    const { addIssue } = await import("../src/writer.js");
    await addIssue({ filePath: join(root, "README.md"), problem: "new", date: "2026-04-17" });
    const body = readFileSync(join(root, "README.md"), "utf8");
    expect(body).toContain("| 2026-04-17 | new |  |");
    expect(body.indexOf("fixed")).toBeLessThan(body.indexOf("new"));
  });
});
```

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

```typescript
export type AddIssueArgs = { filePath: string; problem: string; solution?: string; date?: string };

export async function addIssue(args: AddIssueArgs): Promise<void> {
  await withFileLock(args.filePath, async () => {
    const existing = readFileIfExists(args.filePath) ?? "# Project\n";
    const date = args.date ?? new Date().toISOString().slice(0, 10);
    const row = `| ${date} | ${args.problem} | ${args.solution ?? ""} |`;
    const hasTable = /\|\s*Date\s*\|\s*Problem\s*\|\s*Solution\s*\|/i.test(existing);
    let next: string;
    if (hasTable) {
      const lines = existing.split("\n");
      let insertAt = lines.length;
      for (let i = 0; i < lines.length; i++) {
        if (/\|\s*Date\s*\|\s*Problem\s*\|\s*Solution\s*\|/i.test(lines[i]!)) {
          let j = i + 2;
          while (j < lines.length && lines[j]!.startsWith("|")) j++;
          insertAt = j;
          break;
        }
      }
      lines.splice(insertAt, 0, row);
      next = lines.join("\n");
    } else {
      next = existing.trimEnd() + `\n\n## Issues\n\n| Date | Problem | Solution |\n|---|---|---|\n${row}\n`;
    }
    await atomicWriteFile(args.filePath, next);
    writeAudit({ tool: "add_issue", id: "", file: args.filePath, diff: `+${row}` });
  });
}
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): addIssue"
```

---

### Task 25: Writer — `markProjectInactive`, `archiveDeadEnd`, `bumpVersion`

**Files:**
- Modify: `packages/core/src/writer.ts`
- Modify: `packages/core/test/writer.test.ts`

- [ ] **Step 1: Add tests**

```typescript
describe("writer — side actions", () => {
  it("markProjectInactive sets Status and appends history line", async () => {
    const { root, cleanup } = makeTmpNotes({ "README.md": "# P\n\nStatus: Active\n" });
    cleanupFns.push(cleanup);
    const { markProjectInactive } = await import("../src/writer.js");
    await markProjectInactive({ readmePath: join(root, "README.md"), reason: "shelved", date: "2026-04-17" });
    const body = readFileSync(join(root, "README.md"), "utf8");
    expect(body).toContain("Status: Inactive");
    expect(body).toContain("## Status history");
    expect(body).toContain("2026-04-17");
    expect(body).toContain("shelved");
  });

  it("archiveDeadEnd wraps line range in ~~...~~", async () => {
    const { root, cleanup } = makeTmpNotes({ "a.md": "line one\nline two\nline three\n" });
    cleanupFns.push(cleanup);
    const { archiveDeadEnd } = await import("../src/writer.js");
    await archiveDeadEnd({ filePath: join(root, "a.md"), lineRange: [2, 2] });
    expect(readFileSync(join(root, "a.md"), "utf8")).toBe("line one\n~~line two~~\nline three\n");
  });

  it("bumpVersion renames design-v2.md -> design-v3.md", async () => {
    const { root, cleanup } = makeTmpNotes({ "design-v2.md": "content\n" });
    cleanupFns.push(cleanup);
    const { bumpVersion } = await import("../src/writer.js");
    const newPath = await bumpVersion({ filePath: join(root, "design-v2.md"), newVersion: 3 });
    expect(newPath).toBe(join(root, "design-v3.md"));
    expect(existsSync(join(root, "design-v2.md"))).toBe(false);
    expect(readFileSync(join(root, "design-v3.md"), "utf8")).toBe("content\n");
  });
});
```

Add `import { existsSync } from "node:fs";` to test imports if missing.

- [ ] **Step 2: Run, expect FAIL**

- [ ] **Step 3: Implement**

Add to `writer.ts`:

```typescript
import { renameSync as fsRename, existsSync as fsExists } from "node:fs";

export type MarkInactiveArgs = { readmePath: string; reason?: string; date?: string };

export async function markProjectInactive(args: MarkInactiveArgs): Promise<void> {
  await setStatus({ filePath: args.readmePath, phase: "Inactive" });
  await withFileLock(args.readmePath, async () => {
    const existing = readFileIfExists(args.readmePath) ?? "";
    const date = args.date ?? new Date().toISOString().slice(0, 10);
    const line = `- ${date}: Inactive${args.reason ? ` — ${args.reason}` : ""}`;
    let next: string;
    if (/^## Status history/m.test(existing)) {
      next = existing.replace(/^## Status history\s*\n/m, m => `${m}\n${line}\n`);
    } else {
      next = existing.trimEnd() + `\n\n## Status history\n\n${line}\n`;
    }
    await atomicWriteFile(args.readmePath, next);
    writeAudit({ tool: "mark_project_inactive", id: "", file: args.readmePath, diff: line });
  });
}

export type ArchiveDeadEndArgs = { filePath: string; lineRange: [number, number]; reason?: string };

export async function archiveDeadEnd(args: ArchiveDeadEndArgs): Promise<void> {
  await withFileLock(args.filePath, async () => {
    const body = readFileSync(args.filePath, "utf8");
    const lines = body.split("\n");
    const [lo, hi] = args.lineRange;
    if (lo < 1 || hi > lines.length || lo > hi) throw new Error(`invalid line range ${lo}-${hi}`);
    for (let i = lo - 1; i <= hi - 1; i++) {
      const l = lines[i]!;
      if (l.trim() === "" || /^~~.*~~$/.test(l.trim())) continue;
      lines[i] = `~~${l}~~`;
    }
    await atomicWriteFile(args.filePath, lines.join("\n"));
    writeAudit({ tool: "archive_dead_end", id: "", file: args.filePath, diff: `~L${lo}-${hi}` });
  });
}

export type BumpVersionArgs = { filePath: string; newVersion: number };

export async function bumpVersion(args: BumpVersionArgs): Promise<string> {
  const m = args.filePath.match(/^(.*-v)(\d+)(\.md)$/);
  if (!m) throw new Error(`not a versioned filename: ${args.filePath}`);
  const newPath = `${m[1]}${args.newVersion}${m[3]}`;
  if (!fsExists(args.filePath)) throw new Error(`source missing: ${args.filePath}`);
  fsRename(args.filePath, newPath);
  writeAudit({ tool: "bump_version", id: "", file: args.filePath, diff: `→ ${newPath}` });
  return newPath;
}
```

- [ ] **Step 4: Run, expect PASS**

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(core): markProjectInactive, archiveDeadEnd, bumpVersion"
```

---

## Phase 5 — Web server

### Task 26: Hono server + GET /api/projects

**Files:**
- Create: `packages/web/src/routes.ts`
- Modify: `packages/web/src/server.ts`

- [ ] **Step 1: Write `packages/web/src/routes.ts`**

```typescript
import { Hono } from "hono";
import { serveStatic } from "@hono/node-server/serve-static";
import { discoverProjects } from "@mudrovacky/core";

export type AppDeps = { notesDir: string };

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();
  app.get("/api/projects", c => c.json({ projects: discoverProjects(deps.notesDir) }));
  app.get("/*", serveStatic({ root: "./packages/web/public" }));
  return app;
}
```

- [ ] **Step 2: Rewrite `packages/web/src/server.ts`**

```typescript
import { serve } from "@hono/node-server";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./routes.js";

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
const port = Number(process.env.MUDROVACKY_PORT ?? 4321);

const app = buildApp({ notesDir });
serve({ fetch: app.fetch, port }, info => {
  console.log(`mudrovacky listening on http://localhost:${info.port}`);
  console.log(`watching ${notesDir}`);
});
```

- [ ] **Step 3: Build + manual sanity check**

```bash
npm run build
MUDROVACKY_NOTES_DIR=/Users/mike/git/michalzan/notes node packages/web/dist/server.js &
SERVER_PID=$!
sleep 1
curl -s http://localhost:4321/api/projects | head -c 200
kill $SERVER_PID
```
Expected: JSON starting with `{"projects":[...`.

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(web): Hono + /api/projects"
```

---

### Task 27: SSE hub

**Files:**
- Create: `packages/web/src/sse.ts`

- [ ] **Step 1: Write `packages/web/src/sse.ts`**

```typescript
import type { SSEMessage } from "@mudrovacky/core";

type Subscriber = (msg: SSEMessage) => void;

export class SSEHub {
  private subs = new Set<Subscriber>();

  subscribe(sub: Subscriber): () => void {
    this.subs.add(sub);
    return () => this.subs.delete(sub);
  }

  broadcast(msg: SSEMessage): void {
    for (const sub of this.subs) {
      try { sub(msg); } catch { /* drop broken subscriber */ }
    }
  }

  size(): number { return this.subs.size; }
}
```

- [ ] **Step 2: Commit**

```bash
git add packages/web/src/sse.ts
git commit -m "feat(web): SSE subscriber hub"
```

---

### Task 28: Wire SSE endpoint into routes

**Files:**
- Modify: `packages/web/src/routes.ts`

- [ ] **Step 1: Update `routes.ts`**

```typescript
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { serveStatic } from "@hono/node-server/serve-static";
import { discoverProjects } from "@mudrovacky/core";
import { SSEHub } from "./sse.js";

export type AppDeps = { notesDir: string; hub: SSEHub };

export function buildApp(deps: AppDeps): Hono {
  const app = new Hono();

  app.get("/api/projects", c => c.json({ projects: discoverProjects(deps.notesDir) }));

  app.get("/api/sse", c => streamSSE(c, async stream => {
    const send = (msg: unknown) => stream.writeSSE({ data: JSON.stringify(msg) });
    send({ type: "ping" });
    const unsubscribe = deps.hub.subscribe(send);
    const keepalive = setInterval(() => send({ type: "ping" }), 20_000);
    await new Promise<void>(resolve => {
      c.req.raw.signal.addEventListener("abort", () => {
        clearInterval(keepalive);
        unsubscribe();
        resolve();
      });
    });
  }));

  app.get("/*", serveStatic({ root: "./packages/web/public" }));
  return app;
}
```

- [ ] **Step 2: Update `server.ts`**

```typescript
import { serve } from "@hono/node-server";
import { homedir } from "node:os";
import { join } from "node:path";
import { buildApp } from "./routes.js";
import { SSEHub } from "./sse.js";

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
const port = Number(process.env.MUDROVACKY_PORT ?? 4321);
const hub = new SSEHub();

const app = buildApp({ notesDir, hub });
serve({ fetch: app.fetch, port }, info => {
  console.log(`mudrovacky listening on http://localhost:${info.port}`);
});
```

- [ ] **Step 3: Build + manual check**

```bash
npm run build
MUDROVACKY_NOTES_DIR=/tmp node packages/web/dist/server.js &
SERVER_PID=$!
sleep 1
curl -N -s http://localhost:4321/api/sse | head -c 100 &
CURL_PID=$!
sleep 2
kill $CURL_PID $SERVER_PID 2>/dev/null
```
Expected: curl prints one `data: {"type":"ping"}` line.

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(web): /api/sse endpoint with keepalive"
```

---

### Task 29: Chokidar watcher → broadcast updates

**Files:**
- Create: `packages/web/src/watcher.ts`
- Modify: `packages/web/src/server.ts`

- [ ] **Step 1: Write `packages/web/src/watcher.ts`**

```typescript
import chokidar from "chokidar";
import { discoverProjects } from "@mudrovacky/core";
import type { Project } from "@mudrovacky/core";
import type { SSEHub } from "./sse.js";
import { BLACKLISTED_DIR_NAMES } from "@mudrovacky/core";

export function startWatcher(notesDir: string, hub: SSEHub): void {
  const cache = new Map<string, Project>();
  let debounceTimer: NodeJS.Timeout | undefined;

  const reparse = () => {
    const fresh = discoverProjects(notesDir);
    const freshMap = new Map(fresh.map(p => [p.id, p]));

    for (const [id, prev] of cache) {
      if (!freshMap.has(id)) {
        hub.broadcast({ type: "project-removed", id });
        cache.delete(id);
      }
    }
    for (const p of fresh) {
      const prev = cache.get(p.id);
      if (!prev) {
        hub.broadcast({ type: "project-added", project: p });
      } else if (JSON.stringify(prev) !== JSON.stringify(p)) {
        hub.broadcast({ type: "project-updated", project: p });
      }
      cache.set(p.id, p);
    }
  };

  reparse();

  const ignored = (path: string) => {
    const parts = path.split("/");
    return parts.some(p => BLACKLISTED_DIR_NAMES.has(p));
  };

  chokidar
    .watch(notesDir, {
      ignoreInitial: true,
      ignored,
      awaitWriteFinish: { stabilityThreshold: 200, pollInterval: 50 },
    })
    .on("all", () => {
      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(reparse, 200);
    });
}
```

- [ ] **Step 2: Wire into `server.ts`**

Add after `const hub`:

```typescript
import { startWatcher } from "./watcher.js";
// ...
startWatcher(notesDir, hub);
```

- [ ] **Step 3: Manual test**

```bash
npm run build
TMP=$(mktemp -d)
mkdir -p "$TMP/bikes/vulcan"
echo "# tech-spec" > "$TMP/bikes/vulcan/tech-spec.md"
MUDROVACKY_NOTES_DIR="$TMP" node packages/web/dist/server.js &
SERVER_PID=$!
sleep 1
( curl -N -s http://localhost:4321/api/sse > /tmp/mudrostream.out & ); SSE_PID=$!
sleep 1
echo "- [ ] a new item" >> "$TMP/bikes/vulcan/tech-spec.md"
sleep 1
kill $SSE_PID $SERVER_PID
grep -c "project-updated" /tmp/mudrostream.out
```
Expected: at least `1`.

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(web): chokidar watcher broadcasts SSE project-updated"
```

---

### Task 30: Frontend HTML + CSS skeleton

**Files:**
- Create: `packages/web/public/index.html`
- Create: `packages/web/public/theme.css`

- [ ] **Step 1: Write `packages/web/public/index.html`**

```html
<!doctype html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8">
  <title>mudrovacky</title>
  <link rel="stylesheet" href="/theme.css">
</head>
<body>
  <header>
    <div class="brand">mudrovacky</div>
    <div class="meta"><span id="count">…</span> projects · <span id="synced">connecting…</span></div>
    <button id="theme-toggle" aria-label="Toggle theme">☾</button>
  </header>
  <main id="app"></main>
  <script type="module" src="/app.js"></script>
</body>
</html>
```

- [ ] **Step 2: Write `packages/web/public/theme.css`**

```css
:root {
  --bg: #0d1117;
  --bg-card: #161b22;
  --fg: #c9d1d9;
  --fg-muted: #7d8590;
  --accent: #58a6ff;
  --ok: #3fb950;
  --warn: #d29922;
  --err: #f85149;
}
[data-theme="light"] {
  --bg: #fafafa;
  --bg-card: #ffffff;
  --fg: #1a1a1a;
  --fg-muted: #666;
  --accent: #2563eb;
  --ok: #16a34a;
  --warn: #b45309;
  --err: #dc2626;
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; background: var(--bg); color: var(--fg); font: 13px/1.4 -apple-system, system-ui, sans-serif; }
header { position: sticky; top: 0; display: flex; align-items: center; gap: 1rem; padding: 0.6rem 1rem; background: var(--bg); border-bottom: 1px solid var(--bg-card); z-index: 10; }
.brand { font-weight: 700; color: var(--accent); }
.meta { color: var(--fg-muted); flex: 1; font-size: 12px; }
#theme-toggle { background: none; border: 1px solid var(--fg-muted); color: var(--fg); cursor: pointer; padding: 0.2rem 0.5rem; border-radius: 4px; }
main { padding: 0.5rem 1rem 2rem; }
.domain { margin-top: 1rem; }
.domain > h2 { font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: var(--fg-muted); margin: 0 0 0.4rem; }
.subdomain { font-size: 10px; color: var(--fg-muted); margin: 0.3rem 0 0.3rem 0.5rem; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 0.5rem; }
.card { background: var(--bg-card); border-left: 3px solid var(--fg-muted); padding: 0.5rem 0.7rem; border-radius: 3px; }
.card.phase-build { border-left-color: var(--accent); }
.card.phase-research { border-left-color: var(--warn); }
.card.phase-concept { border-left-color: var(--fg-muted); }
.card.phase-inactive { opacity: 0.5; }
.card h3 { margin: 0; font-size: 13px; font-weight: 600; }
.card .phase { color: var(--fg-muted); font-size: 11px; margin-top: 2px; }
.card .progress { background: var(--bg); height: 3px; border-radius: 2px; overflow: hidden; margin: 4px 0; }
.card .progress > div { background: var(--ok); height: 100%; }
.card .next { color: var(--fg); font-size: 11px; }
.card .foot { color: var(--fg-muted); font-size: 10px; margin-top: 3px; }
.card .issues { color: var(--err); }
```

- [ ] **Step 3: Commit**

```bash
git add packages/web/public
git commit -m "feat(web): frontend HTML shell + dark/light CSS"
```

---

### Task 31: Frontend app.ts — fetch + render + SSE + theme toggle

**Files:**
- Create: `packages/web/public/app.ts`
- Modify: `packages/web/tsconfig.json`
- Modify: `packages/web/package.json`

- [ ] **Step 1: Adjust tsconfig to compile public/**

Replace `packages/web/tsconfig.json`:

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist",
    "rootDir": "."
  },
  "include": ["src/**/*", "public/app.ts"],
  "references": [{ "path": "../core" }]
}
```

Update `packages/web/package.json` to add a postbuild that copies the compiled `app.js` next to `app.ts`:

```json
"scripts": {
  "build": "tsc -b && node -e \"import('node:fs').then(fs=>fs.copyFileSync('dist/public/app.js','public/app.js'))\"",
  "dev": "tsx watch src/server.ts",
  "start": "node dist/src/server.js"
}
```

(The `dist/src/server.js` path change is intentional since `rootDir` widened.)

- [ ] **Step 2: Write `packages/web/public/app.ts`**

```typescript
import type { Project, SSEMessage } from "@mudrovacky/core";

const countEl = document.getElementById("count")!;
const syncedEl = document.getElementById("synced")!;
const appEl = document.getElementById("app")!;
const toggleBtn = document.getElementById("theme-toggle") as HTMLButtonElement;

const stored = localStorage.getItem("theme");
if (stored === "light") document.documentElement.setAttribute("data-theme", "light");
toggleBtn.addEventListener("click", () => {
  const cur = document.documentElement.getAttribute("data-theme");
  const next = cur === "light" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("theme", next);
  toggleBtn.textContent = next === "dark" ? "☾" : "☀";
});

type State = Map<string, Project>;
const state: State = new Map();

async function initialFetch(): Promise<void> {
  const res = await fetch("/api/projects");
  const data: { projects: Project[] } = await res.json();
  data.projects.forEach(p => state.set(p.id, p));
  render();
}

function render(): void {
  countEl.textContent = String(state.size);
  const byDomain = new Map<string, Map<string | undefined, Project[]>>();
  for (const p of [...state.values()].sort((a, b) => a.id.localeCompare(b.id))) {
    if (!byDomain.has(p.domain)) byDomain.set(p.domain, new Map());
    const inner = byDomain.get(p.domain)!;
    if (!inner.has(p.subdomain)) inner.set(p.subdomain, []);
    inner.get(p.subdomain)!.push(p);
  }

  appEl.innerHTML = "";
  for (const [domain, subMap] of byDomain) {
    const section = document.createElement("section");
    section.className = "domain";
    section.innerHTML = `<h2>${domain}</h2>`;
    for (const [sub, projects] of subMap) {
      if (sub) section.insertAdjacentHTML("beforeend", `<div class="subdomain">↳ ${sub}</div>`);
      const grid = document.createElement("div");
      grid.className = "grid";
      projects.forEach(p => grid.appendChild(renderCard(p)));
      section.appendChild(grid);
    }
    appEl.appendChild(section);
  }
}

function renderCard(p: Project): HTMLElement {
  const card = document.createElement("article");
  card.className = `card phase-${phaseClass(p.status.phase)}`;
  card.dataset.projectId = p.id;
  card.innerHTML = `
    <h3>${escape(p.name)}</h3>
    ${p.status.phase ? `<div class="phase">${escape(p.status.phase)}</div>` : ""}
    ${p.status.checkboxes ? `
      <div class="progress"><div style="width:${Math.round(100 * p.status.checkboxes.done / Math.max(1, p.status.checkboxes.total))}%"></div></div>` : ""}
    ${p.status.nextAction ? `<div class="next">→ ${escape(truncate(p.status.nextAction, 60))}</div>` : ""}
    <div class="foot">
      ${p.status.openIssues ? `<span class="issues">⚠ ${p.status.openIssues} issues</span> · ` : ""}
      ${timeAgo(new Date(p.status.lastActivity))}
    </div>
  `;
  return card;
}

function phaseClass(phase?: string): string {
  if (!phase) return "concept";
  const p = phase.toLowerCase();
  if (p.includes("inactive")) return "inactive";
  if (p.includes("build")) return "build";
  if (p.includes("research")) return "research";
  return "concept";
}

function timeAgo(d: Date): string {
  const secs = Math.round((Date.now() - d.getTime()) / 1000);
  if (secs < 60) return `${secs}s ago`;
  if (secs < 3600) return `${Math.round(secs / 60)}m ago`;
  if (secs < 86400) return `${Math.round(secs / 3600)}h ago`;
  return `${Math.round(secs / 86400)}d ago`;
}

function truncate(s: string, n: number): string { return s.length > n ? `${s.slice(0, n - 1)}…` : s; }
function escape(s: string): string { return s.replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]!)); }

function startSSE(): void {
  const es = new EventSource("/api/sse");
  es.onmessage = ev => {
    const msg: SSEMessage = JSON.parse(ev.data);
    syncedEl.textContent = `synced · ${new Date().toLocaleTimeString()}`;
    if (msg.type === "project-added" || msg.type === "project-updated") {
      state.set(msg.project.id, msg.project);
      render();
    } else if (msg.type === "project-removed") {
      state.delete(msg.id);
      render();
    }
  };
  es.onerror = () => { syncedEl.textContent = "reconnecting…"; };
}

initialFetch().then(startSSE);
```

- [ ] **Step 3: Build + smoke check**

```bash
npm run build
MUDROVACKY_NOTES_DIR=/Users/mike/git/michalzan/notes node packages/web/dist/src/server.js &
SERVER_PID=$!
sleep 1
curl -s http://localhost:4321/ | grep -q '<title>mudrovacky</title>'
kill $SERVER_PID
```
Expected: no error (grep succeeds).

- [ ] **Step 4: Open in browser manually, verify layout**

Spawn the server, open `http://localhost:4321`. Verify cards render, theme toggle persists, SSE keeps the clock ticking. This step is a human eyeball check — don't claim complete until you've done it.

- [ ] **Step 5: Commit**

```bash
git commit -am "feat(web): frontend dashboard with SSE live updates + theme toggle"
```

---

## Phase 6 — MCP server

### Task 32: MCP stdio skeleton + `list_projects` tool

**Files:**
- Modify: `packages/mcp/src/server.ts`

- [ ] **Step 1: Rewrite `packages/mcp/src/server.ts`**

```typescript
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import { homedir } from "node:os";
import { join } from "node:path";
import { discoverProjects } from "@mudrovacky/core";

const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");

const server = new Server(
  { name: "mudrovacky", version: "0.1.0" },
  { capabilities: { tools: {} } },
);

const TOOL_DEFS = [
  {
    name: "list_projects",
    description: "List all discovered projects with their parsed status.",
    inputSchema: {
      type: "object",
      properties: {
        filter: {
          type: "object",
          properties: {
            domain: { type: "string" },
            phase: { type: "string" },
          },
        },
      },
    },
  },
];

server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_DEFS }));

server.setRequestHandler(CallToolRequestSchema, async req => {
  const { name, arguments: args } = req.params;
  if (name === "list_projects") {
    const f = (args as any)?.filter ?? {};
    let projects = discoverProjects(notesDir);
    if (f.domain) projects = projects.filter(p => p.domain === f.domain);
    if (f.phase) projects = projects.filter(p => p.status.phase === f.phase);
    return { content: [{ type: "text", text: JSON.stringify(projects, null, 2) }] };
  }
  throw new Error(`unknown tool: ${name}`);
});

await server.connect(new StdioServerTransport());
```

- [ ] **Step 2: Build + manual inspector smoke (optional)**

```bash
npm run build
echo '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' | node packages/mcp/dist/server.js | head -c 400
```
Expected: JSON payload listing `list_projects`.

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(mcp): stdio server + list_projects tool"
```

---

### Task 33: MCP — `get_project`, `read_project_file`

**Files:**
- Modify: `packages/mcp/src/server.ts`

- [ ] **Step 1: Add tool defs and handlers**

Append to `TOOL_DEFS`:

```typescript
{
  name: "get_project",
  description: "Return a single project by id.",
  inputSchema: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" } },
  },
},
{
  name: "read_project_file",
  description: "Read a markdown file from the project.",
  inputSchema: {
    type: "object",
    required: ["id", "file"],
    properties: { id: { type: "string" }, file: { type: "string" } },
  },
},
```

Add helper + handlers (inside `CallToolRequestSchema` handler):

```typescript
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function findProject(id: string) {
  const p = discoverProjects(notesDir).find(x => x.id === id);
  if (!p) throw new Error(`project not found: ${id}`);
  return p;
}

function safeFilePath(projectPath: string, file: string): string {
  const abs = resolve(projectPath, file);
  if (!abs.startsWith(resolve(projectPath) + "/") && abs !== resolve(projectPath)) {
    throw new Error(`path outside project: ${file}`);
  }
  return abs;
}
```

Extend the call handler:

```typescript
if (name === "get_project") {
  const p = findProject((args as any).id);
  return { content: [{ type: "text", text: JSON.stringify(p, null, 2) }] };
}
if (name === "read_project_file") {
  const p = findProject((args as any).id);
  const path = safeFilePath(p.path, (args as any).file);
  return { content: [{ type: "text", text: readFileSync(path, "utf8") }] };
}
```

- [ ] **Step 2: Build**

```bash
npm run build
```

- [ ] **Step 3: Commit**

```bash
git commit -am "feat(mcp): get_project + read_project_file"
```

---

### Task 34: MCP — write tools wired to core writer

**Files:**
- Modify: `packages/mcp/src/server.ts`

- [ ] **Step 1: Add tool defs**

Append to `TOOL_DEFS`:

```typescript
{
  name: "append_build_log_entry",
  description: "Append a dated entry to build-log.md in the project. Creates file if missing.",
  inputSchema: {
    type: "object",
    required: ["id", "text"],
    properties: { id: { type: "string" }, text: { type: "string" }, date: { type: "string" } },
  },
},
{
  name: "toggle_checkbox",
  description: "Flip - [ ] ↔ - [x] at a specific line of a project file.",
  inputSchema: {
    type: "object",
    required: ["id", "file", "line"],
    properties: { id: { type: "string" }, file: { type: "string" }, line: { type: "number" } },
  },
},
{
  name: "set_status",
  description: "Set the Status: line on the project's primary file.",
  inputSchema: {
    type: "object",
    required: ["id", "phase"],
    properties: { id: { type: "string" }, phase: { type: "string" } },
  },
},
{
  name: "add_issue",
  description: "Add a row to the project's issues table. Creates table if missing.",
  inputSchema: {
    type: "object",
    required: ["id", "problem"],
    properties: { id: { type: "string" }, problem: { type: "string" }, solution: { type: "string" }, file: { type: "string" } },
  },
},
{
  name: "mark_project_inactive",
  description: "Set Status: Inactive and append a dated line to Status history.",
  inputSchema: {
    type: "object",
    required: ["id"],
    properties: { id: { type: "string" }, reason: { type: "string" } },
  },
},
{
  name: "archive_dead_end",
  description: "Wrap a line range in ~~...~~ strikethrough per dead-end convention.",
  inputSchema: {
    type: "object",
    required: ["id", "file", "line_range"],
    properties: {
      id: { type: "string" },
      file: { type: "string" },
      line_range: { type: "array", items: { type: "number" }, minItems: 2, maxItems: 2 },
      reason: { type: "string" },
    },
  },
},
{
  name: "bump_version",
  description: "Rename design-vN.md to design-v{new_version}.md.",
  inputSchema: {
    type: "object",
    required: ["id", "file", "new_version"],
    properties: { id: { type: "string" }, file: { type: "string" }, new_version: { type: "number" } },
  },
},
```

- [ ] **Step 2: Add handlers**

At top of `server.ts`:

```typescript
import {
  appendBuildLogEntry,
  toggleCheckbox,
  setStatus,
  addIssue,
  markProjectInactive,
  archiveDeadEnd,
  bumpVersion,
} from "@mudrovacky/core";
```

Inside the call handler (after read handlers), add:

```typescript
if (name === "append_build_log_entry") {
  const a = args as any;
  const p = findProject(a.id);
  await appendBuildLogEntry({ projectPath: p.path, text: a.text, date: a.date });
  return ok(`appended to ${p.id}/build-log.md`);
}
if (name === "toggle_checkbox") {
  const a = args as any;
  const p = findProject(a.id);
  await toggleCheckbox({ filePath: safeFilePath(p.path, a.file), line: a.line });
  return ok(`toggled ${p.id}/${a.file}:${a.line}`);
}
if (name === "set_status") {
  const a = args as any;
  const p = findProject(a.id);
  const readme = p.files.includes("README.md") ? "README.md" : p.files[0];
  if (!readme) throw new Error(`${p.id} has no md file to update`);
  await setStatus({ filePath: safeFilePath(p.path, readme), phase: a.phase });
  return ok(`set_status ${p.id} -> ${a.phase}`);
}
if (name === "add_issue") {
  const a = args as any;
  const p = findProject(a.id);
  const targetFile = a.file ?? (p.files.includes("build-log.md") ? "build-log.md" : p.files.includes("README.md") ? "README.md" : p.files[0]);
  if (!targetFile) throw new Error(`${p.id} has no md file to update`);
  await addIssue({ filePath: safeFilePath(p.path, targetFile), problem: a.problem, solution: a.solution });
  return ok(`add_issue ${p.id}`);
}
if (name === "mark_project_inactive") {
  const a = args as any;
  const p = findProject(a.id);
  const readme = p.files.includes("README.md") ? "README.md" : p.files[0];
  if (!readme) throw new Error(`${p.id} has no md file to update`);
  await markProjectInactive({ readmePath: safeFilePath(p.path, readme), reason: a.reason });
  return ok(`inactive: ${p.id}`);
}
if (name === "archive_dead_end") {
  const a = args as any;
  const p = findProject(a.id);
  await archiveDeadEnd({ filePath: safeFilePath(p.path, a.file), lineRange: a.line_range, reason: a.reason });
  return ok(`archived ${p.id}/${a.file}:${a.line_range[0]}-${a.line_range[1]}`);
}
if (name === "bump_version") {
  const a = args as any;
  const p = findProject(a.id);
  const newPath = await bumpVersion({ filePath: safeFilePath(p.path, a.file), newVersion: a.new_version });
  return ok(`bumped: ${newPath}`);
}
```

Add helper near top:

```typescript
function ok(msg: string) { return { content: [{ type: "text", text: msg }] }; }
```

- [ ] **Step 3: Build**

```bash
npm run build
```
Expected: no TS errors.

- [ ] **Step 4: Commit**

```bash
git commit -am "feat(mcp): wire write + side-action tools to core writer"
```

---

### Task 35: MCP — smoke test via in-memory transport

**Files:**
- Create: `packages/mcp/test/server.test.ts`
- Modify: `packages/mcp/src/server.ts` (export a factory)

- [ ] **Step 1: Refactor `server.ts` to export a factory**

Wrap the server creation:

```typescript
export function buildMcpServer(notesDir: string): Server {
  const server = new Server(/* ... */);
  // register handlers using local `notesDir`
  return server;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const notesDir = process.env.MUDROVACKY_NOTES_DIR ?? join(homedir(), "git/michalzan/notes");
  const server = buildMcpServer(notesDir);
  await server.connect(new StdioServerTransport());
}
```

Convert prior top-level `notesDir` references inside handlers to use the parameter.

- [ ] **Step 2: Write test**

```typescript
// packages/mcp/test/server.test.ts
import { describe, it, expect, afterEach } from "vitest";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildMcpServer } from "../src/server.js";

let cleanupFns: Array<() => void> = [];
afterEach(() => { cleanupFns.forEach(fn => fn()); cleanupFns = []; });

function makeNotes() {
  const root = mkdtempSync(join(tmpdir(), "mudrovacky-mcp-"));
  mkdirSync(join(root, "bikes/vulcan"), { recursive: true });
  writeFileSync(join(root, "bikes/vulcan/README.md"), "# Vulcan\n\nStatus: Build phase\n");
  cleanupFns.push(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

describe("mcp server smoke", () => {
  it("list_projects returns the seeded project", async () => {
    const notesDir = makeNotes();
    const server = buildMcpServer(notesDir);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await server.connect(serverTransport);
    const client = new Client({ name: "test", version: "1" }, { capabilities: {} });
    await client.connect(clientTransport);

    const result = await client.callTool({ name: "list_projects", arguments: {} });
    const text = (result.content[0] as any).text as string;
    const projects = JSON.parse(text);
    expect(projects).toHaveLength(1);
    expect(projects[0].id).toBe("bikes/vulcan");
    expect(projects[0].status.phase).toBe("Build phase");
  });
});
```

- [ ] **Step 3: Run test, expect PASS**

```bash
npm test -w @mudrovacky/mcp
```

- [ ] **Step 4: Commit**

```bash
git commit -am "test(mcp): in-memory transport smoke covers list_projects"
```

---

## Phase 7 — Polish

### Task 36: End-to-end manual verification + final doc polish

**Files:**
- Modify: `README.md`

- [ ] **Step 1: Full build + test**

```bash
npm run build
npm test
npm run typecheck
```
Expected: all green.

- [ ] **Step 2: End-to-end manual smoke**

```bash
MUDROVACKY_NOTES_DIR=/Users/mike/git/michalzan/notes npm start
```
Then open `http://localhost:4321` in browser. Verify:
- All 16 projects render grouped by domain/sub-domain
- Theme toggle works and persists
- Editing a `.md` file in `notes/` within 2 seconds updates the affected card
- `curl -s http://localhost:4321/api/projects | jq '.projects | length'` returns `16`

Do not claim complete until all four items verified with your own eyes.

- [ ] **Step 3: Register MCP + live tool check**

```bash
claude mcp add mudrovacky node "$(pwd)/packages/mcp/dist/server.js"
```

In a fresh Claude Code session, ask: "use mudrovacky MCP list_projects and tell me the phases". Confirm it responds with project data.

- [ ] **Step 4: Update README with any discovered gotchas**

Add a `## Troubleshooting` section to `README.md` for anything surprising you hit during the e2e run (e.g., macOS fs event lag, port conflicts).

- [ ] **Step 5: Final commit**

```bash
git commit -am "docs: add troubleshooting section after e2e verification"
```

---

## Self-Review

**Spec coverage (spot check):**

| Spec section | Task(s) |
|---|---|
| §3 Architecture — two processes, shared core | Tasks 1–4 |
| §4 Data model | Task 5 |
| §5 Discovery heuristic + ignore | Tasks 6–11 |
| §6 Parsing signals | Tasks 12–18 |
| §7 Web server + SSE + chokidar | Tasks 26–31 |
| §8 MCP tools (all 10) | Tasks 32–34 |
| §9 Env vars | Tasks 3, 26, 32 |
| §10 Commands | Task 1 (README) |
| §11 Testing | Tasks throughout + 35 |
| §12 Edge cases | Covered incrementally; notes/ missing → server logs (verify in Task 36) |

**Red flags scanned:** no "TBD" / "add error handling" placeholders. Every code step has concrete code. Every test step has the assertion.

**Type consistency:** `Project`, `ProjectStatus`, `SSEMessage` defined in Task 5; imported unchanged in all later tasks. Writer functions (`appendBuildLogEntry`, `toggleCheckbox`, `setStatus`, `addIssue`, `markProjectInactive`, `archiveDeadEnd`, `bumpVersion`) defined once in Phase 4; imported by MCP in Phase 6 with matching signatures.

**Open spec items (§14) still open by design** — resolved during implementation:
- click-to-open editor mechanism → implemented minimally in Task 31 (card has `data-project-id`; concrete editor deep-link left as future enhancement; no task depends on it)
- phase bucket palette → picked in Task 30 CSS (build/research/concept/inactive)
- CLAUDE.md table fallback for phase — not implemented in v1; `Status:` line is enough. Documented as future enhancement in Task 36 README update if needed.
