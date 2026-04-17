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
    nextAction: extractNextAction(projectPath, files),
    recentBuildLog: extractRecentBuildLog(projectPath, files),
    openIssues: extractOpenIssues(projectPath, files),
  };
}

function readMd(projectPath: string, file: string): string {
  return readFileSync(join(projectPath, file), "utf8");
}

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

const NEXT_ACTION_FILE_PRIORITY = ["build-log.md", "README.md"];
const NEXT_SECTION_HEADINGS = /^#{1,6}\s+(Next steps|Next|TODO|Plan)\s*$/im;

function extractNextAction(projectPath: string, files: string[]): string | undefined {
  const ordered = [
    ...NEXT_ACTION_FILE_PRIORITY.filter(f => files.includes(f)),
    ...files.filter(f => !NEXT_ACTION_FILE_PRIORITY.includes(f)).sort(),
  ];
  for (const f of ordered) {
    const m = readMd(projectPath, f).match(/^\s*[-*]\s+\[\s\]\s+(.+)$/m);
    if (m) return m[1]!.trim();
  }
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
