import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { ProjectStatus } from "./types.js";

export function parseProjectStatus(projectPath: string, files: string[]): ProjectStatus {
  const lastActivity = files.length === 0
    ? statSync(projectPath).mtime
    : files
        .map(f => statSync(join(projectPath, f)).mtime)
        .sort((a, b) => b.getTime() - a.getTime())[0]!;
  return {
    lastActivity,
    phase: extractPhase(projectPath, files),
    checkboxes: extractCheckboxes(projectPath, files),
  };
}

function readMd(projectPath: string, file: string): string {
  return readFileSync(join(projectPath, file), "utf8");
}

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

const PHASE_FILE_PRIORITY = ["README.md", "tech-spec.md", "design-brief.md"];

function extractPhase(projectPath: string, files: string[]): string | undefined {
  const candidates = PHASE_FILE_PRIORITY.filter(f => files.includes(f));
  for (const cand of candidates) {
    const match = readMd(projectPath, cand).match(/^Status:\s*(.+?)\.?\s*$/m);
    if (match) return match[1]!.trim();
  }
  for (const f of files) {
    const match = readMd(projectPath, f).match(/^Status:\s*(.+?)\.?\s*$/m);
    if (match) return match[1]!.trim();
  }
  return undefined;
}
