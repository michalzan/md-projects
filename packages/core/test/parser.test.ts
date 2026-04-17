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
