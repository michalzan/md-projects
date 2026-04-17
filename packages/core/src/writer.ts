import { writeFileSync, renameSync, readFileSync, existsSync, mkdirSync, appendFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { randomBytes } from "node:crypto";

const locks = new Map<string, Promise<void>>();

export async function withFileLock<T>(path: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(path) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>(r => { release = r; });
  const chained = prev.then(() => current);
  locks.set(path, chained);
  await prev;
  try {
    return await fn();
  } finally {
    release();
    if (locks.get(path) === chained) locks.delete(path);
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

export type AuditEntry = { tool: string; id: string; file: string; diff: string };

function auditPath(): string {
  const override = (globalThis as unknown as { __MUDROVACKY_AUDIT_PATH__?: string }).__MUDROVACKY_AUDIT_PATH__;
  if (override) return override;
  const home = process.env.HOME ?? "/tmp";
  return join(home, ".local", "state", "mudrovacky", "audit.log");
}

export function writeAudit(entry: AuditEntry): void {
  const path = auditPath();
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify({ timestamp: new Date().toISOString(), ...entry }) + "\n");
}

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
  if (!existsSync(args.filePath)) throw new Error(`source missing: ${args.filePath}`);
  renameSync(args.filePath, newPath);
  writeAudit({ tool: "bump_version", id: "", file: args.filePath, diff: `→ ${newPath}` });
  return newPath;
}
