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
