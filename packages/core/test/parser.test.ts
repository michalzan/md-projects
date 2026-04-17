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
