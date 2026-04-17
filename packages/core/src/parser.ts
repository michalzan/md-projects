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
