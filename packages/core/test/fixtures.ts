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
