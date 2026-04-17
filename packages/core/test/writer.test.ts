import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { readFileSync as fsRead, rmSync } from "node:fs";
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

describe("writer — audit log", () => {
  it("appends one JSON line per audited write", async () => {
    const { writeAudit } = await import("../src/writer.js");
    const tmpLog = join(tmpdir(), `mudro-audit-${Date.now()}.log`);
    (globalThis as unknown as { __MUDROVACKY_AUDIT_PATH__?: string }).__MUDROVACKY_AUDIT_PATH__ = tmpLog;
    writeAudit({ tool: "test_tool", id: "x/y", file: "a.md", diff: "+hello" });
    writeAudit({ tool: "test_tool", id: "x/y", file: "b.md", diff: "+world" });
    const lines = fsRead(tmpLog, "utf8").trim().split("\n");
    expect(lines).toHaveLength(2);
    expect(JSON.parse(lines[0]!)).toMatchObject({ tool: "test_tool", file: "a.md" });
    rmSync(tmpLog);
  });
});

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

import { existsSync as fsExists2 } from "node:fs";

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
    expect(fsExists2(join(root, "design-v2.md"))).toBe(false);
    expect(readFileSync(join(root, "design-v3.md"), "utf8")).toBe("content\n");
  });
});
